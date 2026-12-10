---- MODULE LocalSlices ----
(***************************************************************************)
(* The slices a browser holds to answer a tab's tiles itself, under every  *)
(* order of the viewer moving between tabs, picks and contexts, reads of   *)
(* slices answered, refused or failing late, the slices aging, and the     *)
(* dashboard closing. It models createLocalTiles() in                     *)
(* packages/react/src/local-tiles.ts.                                     *)
(*                                                                         *)
(* What is shown is a demand: a scope (the dashboard, its version, the     *)
(* refresh and the host's context) and a key within it (the picks and the  *)
(* tab's tiles). Each change of what is shown is answered at once         *)
(* (`Show`, the queue's update calling `answer`): a read under way for     *)
(* another demand is ended; tiles are drawn from what is held when it is   *)
(* of the shown scope and fresh; and a read is started where nothing      *)
(* fits, or the held slices were read for other picks and left a tile      *)
(* unanswered, unless the read for this demand is under way or was        *)
(* refused. A read's reply installs only if it is still the read under    *)
(* way. Runs of the real holder are checked against it with               *)
(* LocalSlicesConform.cfg in packages/react/test/local-slices-conform.test.tsx *)
(* (one tile: `unanswered` is that tile left to the server).               *)
(***************************************************************************)
EXTENDS Integers, FiniteSets

CONSTANTS
    Scopes,    \* dashboards (and versions, refreshes, contexts) a viewer may be shown
    Keys,      \* picks and tiles within one
    MaxReads   \* reads of slices the model starts at most

Demands == Scopes \X Keys
None == <<"none", "none">>
Ids == 1..MaxReads

VARIABLES
    shown,     \* the demand shown, or None before the first and after the dashboard closed
    flight,    \* the read under way: its id, or 0
    reads,     \* each read started: its demand and its state (out, answered, refused, failed, aborted)
    held,      \* the slices held: [id, demand, fresh], or a record with id 0
    refused,   \* the demand whose read was refused last, or None
    drawn,     \* the last tiles drawn from slices: [for, from] demands (None for each), and whether they were fresh
    replaced,  \* the shown demand's slices were replaced by another's (what must never happen)
    stopped    \* the dashboard closed

vars == <<shown, flight, reads, held, refused, drawn, replaced, stopped>>

NoRead == [d |-> None, st |-> "none"]
NoHeld == [id |-> 0, d |-> None, fresh |-> FALSE]
Started == {i \in Ids : reads[i].st /= "none"}
Next0 == Cardinality(Started) + 1

Init ==
    /\ shown = None
    /\ flight = 0
    /\ reads = [i \in Ids |-> NoRead]
    /\ held = NoHeld
    /\ refused = None
    /\ drawn = [for |-> None, from |-> None, fresh |-> TRUE]
    /\ replaced = FALSE
    /\ stopped = FALSE

\* The read under way ended, its reply to be ignored (`flight.controller.abort()`).
Ended(rs, i) == IF i = 0 THEN rs ELSE [rs EXCEPT ![i].st = IF @ = "out" THEN "aborted" ELSE @]

\* Whether the held slices answer what is shown: of its scope, and fresh (`heldFor`).
Ours(d) == held.id /= 0 /\ held.d[1] = d[1] /\ held.fresh

\* A read for `d` is started, unless it is under way or was refused (`load`); it ends the one
\* under way. `rs` and `f` are the reads and the read under way before it.
Load(d, rs, f) ==
    IF (f /= 0 /\ rs[f].d = d) \/ refused = d \/ Next0 > MaxReads
    THEN /\ reads' = rs /\ flight' = f
    ELSE /\ reads' = [Ended(rs, f) EXCEPT ![Next0] = [d |-> d, st |-> "out"]]
         /\ flight' = Next0

\* What is shown changes, or is answered again: a read for another demand ends (`endOthers`);
\* tiles are drawn from held slices that are ours; and a read starts where none fits, or where
\* the slices, read for other picks, left a tile unanswered (`unanswered`).
Show(d, unanswered) ==
    /\ ~stopped
    /\ shown' = d
    /\ LET f == IF flight /= 0 /\ reads[flight].d /= d THEN 0 ELSE flight
           rs == IF flight /= 0 /\ reads[flight].d /= d THEN Ended(reads, flight) ELSE reads
       IN IF Ours(d)
          THEN /\ drawn' = IF unanswered THEN drawn ELSE [for |-> d, from |-> held.d, fresh |-> held.fresh]
               /\ IF unanswered /\ held.d /= d THEN Load(d, rs, f) ELSE reads' = rs /\ flight' = f
          ELSE /\ drawn' = drawn
               /\ Load(d, rs, f)
    /\ UNCHANGED <<held, refused, replaced, stopped>>

\* A read's reply: slices installed, a refusal (held dropped, the demand not asked again), or a
\* failure (nothing changes). A read already ended may still reply, late: only the read under way
\* changes anything (`flight !== mine`).
Reply(i, how) ==
    /\ reads[i].st \in {"out", "aborted"}
    /\ reads' = [reads EXCEPT ![i].st = IF @ = "out" THEN how ELSE @]
    /\ IF i /= flight
       THEN UNCHANGED <<flight, held, refused, replaced>>
       ELSE /\ flight' = 0
            /\ CASE how = "answered" ->
                      /\ held' = [id |-> i, d |-> reads[i].d, fresh |-> TRUE]
                      /\ refused' = None
                      /\ replaced' = (replaced \/ (held.d = shown /\ reads[i].d /= shown))
                 [] how = "refused" ->
                      /\ held' = NoHeld /\ refused' = reads[i].d /\ UNCHANGED replaced
                 [] OTHER -> UNCHANGED <<held, refused, replaced>>
    /\ UNCHANGED <<shown, drawn, stopped>>

\* The held slices age past their five minutes (`KEPT_MS`).
Age ==
    /\ held.fresh
    /\ held' = [held EXCEPT !.fresh = FALSE]
    /\ UNCHANGED <<shown, flight, reads, refused, drawn, replaced, stopped>>

\* The dashboard closes: the read under way ends, and nothing more is asked (`stop`).
Stop ==
    /\ ~stopped
    /\ stopped' = TRUE
    /\ shown' = None
    /\ reads' = Ended(reads, flight)
    /\ flight' = 0
    /\ UNCHANGED <<held, refused, drawn, replaced>>

Finished == stopped /\ \A i \in Ids : reads[i].st /= "out" /\ UNCHANGED vars

Next ==
    \/ \E d \in Demands, u \in BOOLEAN : Show(d, u)
    \/ \E i \in Ids, how \in {"answered", "refused", "failed"} : Reply(i, how)
    \/ Age \/ Stop \/ Finished

\* Every read is settled in time: answered, refused, failed, or ended.
Spec ==
    /\ Init /\ [][Next]_vars
    /\ \A i \in Ids : WF_vars(\E how \in {"answered", "refused", "failed"} : Reply(i, how))

\* ------------------------------------------------------------------------
\* Promises

\* Tiles are drawn only from slices of the shown scope: never another dashboard's or context's.
DrawnOfScope == drawn.for /= None => drawn.from[1] = drawn.for[1]

\* At most one read is under way, and it is the one the holder waits for.
OneFlight == \A i \in Ids : reads[i].st = "out" => i = flight \/ stopped

\* Held slices come from a read that was under way when it answered: never one already ended.
HeldFromLiveRead == held.id /= 0 => reads[held.id].st = "answered"

\* A refused demand is not asked again until another read answers: no loop of refusals.
RefusedNotAsked ==
    refused /= None => Cardinality({i \in Ids : reads[i].d = refused /\ reads[i].st = "out"}) = 0

\* The shown demand's slices are never replaced by another's (a tab left, returned to).
KeepsShown == ~replaced

\* Tiles are drawn only from fresh slices: slices past their age are read again first.
DrawnFresh == drawn.for /= None => drawn.fresh

\* Once closed, nothing is under way.
StopEnds == stopped => flight = 0

\* Every read started settles.
Settles == \A i \in Ids : reads[i].st = "out" ~> reads[i].st \in {"answered", "refused", "failed", "aborted"}

====
