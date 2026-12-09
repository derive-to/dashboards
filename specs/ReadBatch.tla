---- MODULE ReadBatch ----
(***************************************************************************)
(* One request's reads of a provider that batches, under every order of   *)
(* reads asked, sends, answers, failures, deadlines, the stream's end and  *)
(* its cancel. It models readBatch() in                                    *)
(* packages/derive-dashboards/src/read-batch.ts and dispatch() in          *)
(* packages/core/src/engine/provider/dispatch.ts.                          *)
(*                                                                         *)
(* A read is asked, queued, sent in a group (one call; a group of more     *)
(* than one is several reads merged, `combine.ts`), and answered with its  *)
(* own columns. A group that fails in any way (the call, its shape, one    *)
(* member's cells: `BadCell`) has each of its live reads asked once alone; *)
(* a group of one that fails in its slot fails as itself; a whole call     *)
(* that fails asks its lone reads alone too. A stop (the request gone, or  *)
(* the call past its deadline) asks nothing again. Every read is bounded  *)
(* by its own deadline at every step (`Expire`), so it settles even when   *)
(* the host never answers. The stream's end (`Close`) sends what is queued *)
(* and lets later reads go straight to the host, outside the batch; a     *)
(* stream cancelled after its end does nothing; the request going away    *)
(* (`Abort`) stops every read still unsettled. One connection's queue is   *)
(* modelled: queues of two connections share no state.                    *)
(* Runs of the real batch are checked against it with ReadBatchConform.cfg *)
(* in packages/derive-dashboards/test/read-batch-conform.test.ts.         *)
(***************************************************************************)
EXTENDS Integers, FiniteSets

CONSTANTS Reads   \* the reads one request asks of the provider

VARIABLES
    st,       \* each read: idle, queued, sent, rerun, direct, done, failed
    by,       \* why a read failed: none, self (its own call), rerun, deadline, abort
    group,    \* each sent read's group: the reads sent with it in one call
    reruns,   \* each read's lone asks after its group failed
    settles,  \* how many times each read was settled (answered or failed)
    closed,   \* the stream ended
    aborted,  \* the request went away, or the stream was cancelled before its end
    stopper   \* what stopped the reads: none, request (it went away), or stream (cancelled)

vars == <<st, by, group, reruns, settles, closed, aborted, stopper>>

Terminal == {"done", "failed"}
Unsettled == {r \in Reads : st[r] \notin Terminal /\ st[r] /= "idle"}
Queued == {r \in Reads : st[r] = "queued"}

Init ==
    /\ st = [r \in Reads |-> "idle"]
    /\ by = [r \in Reads |-> "none"]
    /\ group = [r \in Reads |-> {}]
    /\ reruns = [r \in Reads |-> 0]
    /\ settles = [r \in Reads |-> 0]
    /\ closed = FALSE
    /\ aborted = FALSE
    /\ stopper = "none"

\* Settles `r` with `outcome` and, for a failure, why.
Settle(r, outcome, why) ==
    /\ st' = [st EXCEPT ![r] = outcome]
    /\ by' = [by EXCEPT ![r] = why]
    /\ settles' = [settles EXCEPT ![r] = @ + 1]

\* A tile asks a read: queued in the batch; after the stream's end straight to the host; after
\* the abort refused at once.
Ask(r) ==
    /\ st[r] = "idle"
    /\ CASE aborted -> Settle(r, "failed", "abort")
          [] closed -> st' = [st EXCEPT ![r] = "direct"] /\ UNCHANGED <<by, settles>>
          [] OTHER -> st' = [st EXCEPT ![r] = "queued"] /\ UNCHANGED <<by, settles>>
    /\ UNCHANGED <<group, reruns, closed, aborted, stopper>>

\* The queue is sent when its timer fires: its reads in groups, each one call.
Send(g) ==
    /\ Queued /= {} /\ ~aborted
    /\ g /= {} /\ g \subseteq Queued
    /\ st' = [r \in Reads |-> IF r \in g THEN "sent" ELSE st[r]]
    /\ group' = [r \in Reads |-> IF r \in g THEN g ELSE group[r]]
    /\ UNCHANGED <<by, reruns, settles, closed, aborted, stopper>>

\* The group's live reads, sent and unsettled.
Live(g) == {r \in g : st[r] = "sent"}

Groups == {group[r] : r \in {x \in Reads : st[x] = "sent"}}

\* The group's answer: every member checked, then each given its own columns.
Answer(g) ==
    /\ g \in Groups /\ Live(g) /= {}
    /\ st' = [r \in Reads |-> IF r \in Live(g) THEN "done" ELSE st[r]]
    /\ settles' = [r \in Reads |-> IF r \in Live(g) THEN settles[r] + 1 ELSE settles[r]]
    /\ UNCHANGED <<by, group, reruns, closed, aborted, stopper>>

\* A group that failed: `whole` (the call itself) or its slot. A merged group, or a whole call,
\* asks each live read once alone; a lone read's own slot fails it as itself.
Fail(g, kind) ==
    /\ g \in Groups /\ Live(g) /= {}
    /\ IF Cardinality(g) > 1 \/ kind = "whole"
       THEN /\ st' = [r \in Reads |-> IF r \in Live(g) THEN "rerun" ELSE st[r]]
            /\ reruns' = [r \in Reads |-> IF r \in Live(g) THEN reruns[r] + 1 ELSE reruns[r]]
            /\ UNCHANGED <<by, settles>>
       ELSE /\ st' = [r \in Reads |-> IF r \in Live(g) THEN "failed" ELSE st[r]]
            /\ by' = [r \in Reads |-> IF r \in Live(g) THEN "self" ELSE by[r]]
            /\ settles' = [r \in Reads |-> IF r \in Live(g) THEN settles[r] + 1 ELSE settles[r]]
            /\ UNCHANGED reruns
    /\ UNCHANGED <<group, closed, aborted, stopper>>

\* A merged answer whose cells do not read for one member: the group fails, never that member.
BadCell(g) == Cardinality(g) > 1 /\ Fail(g, "slot")

\* The call stopped (past its deadline, the latest of its reads): asked again never.
Stopped(g) ==
    /\ g \in Groups /\ Live(g) /= {}
    /\ st' = [r \in Reads |-> IF r \in Live(g) THEN "failed" ELSE st[r]]
    /\ by' = [r \in Reads |-> IF r \in Live(g) THEN "deadline" ELSE by[r]]
    /\ settles' = [r \in Reads |-> IF r \in Live(g) THEN settles[r] + 1 ELSE settles[r]]
    /\ UNCHANGED <<group, reruns, closed, aborted, stopper>>

\* A read asked again alone: its own answer, or its own failure.
RerunAnswer(r) == st[r] = "rerun" /\ Settle(r, "done", "none") /\ UNCHANGED <<group, reruns, closed, aborted, stopper>>
RerunFail(r) == st[r] = "rerun" /\ Settle(r, "failed", "rerun") /\ UNCHANGED <<group, reruns, closed, aborted, stopper>>

\* A read asked straight of the host after the stream's end: outside the batch, it ends as itself.
DirectEnd(r) ==
    /\ st[r] = "direct"
    /\ \E outcome \in {"done", "failed"} : Settle(r, outcome, IF outcome = "done" THEN "none" ELSE "self")
    /\ UNCHANGED <<group, reruns, closed, aborted, stopper>>

\* A read's own deadline, at any step: it settles, whatever the host does. Time always passes
\* (weak fairness in Spec), so every read asked settles.
Expire(r) ==
    /\ st[r] \in {"queued", "sent", "rerun", "direct"}
    /\ Settle(r, "failed", "deadline")
    /\ UNCHANGED <<group, reruns, closed, aborted, stopper>>

\* `parts` splits `set` into groups: none empty, none sharing a read, all of it covered.
Splits(parts, set) ==
    /\ {} \notin parts
    /\ UNION parts = set
    /\ \A a, b \in parts : a = b \/ a \cap b = {}

\* The stream ended: what is queued is sent at once, in groups (`parts`), and later reads go
\* straight to the host.
Close(parts) ==
    /\ ~closed /\ ~aborted
    /\ Splits(parts, Queued)
    /\ closed' = TRUE
    /\ st' = [r \in Reads |-> IF r \in Queued THEN "sent" ELSE st[r]]
    /\ group' = [r \in Reads |-> IF r \in Queued THEN CHOOSE g \in parts : r \in g ELSE group[r]]
    /\ UNCHANGED <<by, reruns, settles, aborted, stopper>>

\* The request went away, or the stream was cancelled before its end: every unsettled read stops.
StopAll ==
    /\ aborted' = TRUE
    /\ st' = [r \in Reads |-> IF r \in Unsettled THEN "failed" ELSE st[r]]
    /\ by' = [r \in Reads |-> IF r \in Unsettled THEN "abort" ELSE by[r]]
    /\ settles' = [r \in Reads |-> IF r \in Unsettled THEN settles[r] + 1 ELSE settles[r]]
    /\ UNCHANGED <<group, reruns, closed>>

\* The request went away: it stops every unsettled read, before or after the stream's end.
Abort == ~aborted /\ StopAll /\ stopper' = "request"
\* The stream cancelled: before its end it stops every read; after its end it does nothing.
Cancel == ~aborted /\ ~closed /\ StopAll /\ stopper' = "stream"

\* Every read asked and settled: nothing more happens.
Finished == (\A r \in Reads : st[r] \in Terminal) /\ UNCHANGED vars

Next ==
    \/ \E r \in Reads : Ask(r) \/ RerunAnswer(r) \/ RerunFail(r) \/ Expire(r) \/ DirectEnd(r)
    \/ \E g \in SUBSET Reads : Send(g)
    \/ \E g \in SUBSET Reads : Answer(g) \/ BadCell(g) \/ Stopped(g)
    \/ \E g \in SUBSET Reads, kind \in {"whole", "slot"} : Fail(g, kind)
    \/ \E parts \in SUBSET SUBSET Reads : Close(parts)
    \/ Abort \/ Cancel
    \/ Finished

\* Time passes: a read's deadline comes. Nothing is assumed of the host.
Spec == Init /\ [][Next]_vars /\ \A r \in Reads : WF_vars(Expire(r))

\* ------------------------------------------------------------------------
\* Promises

\* Each read is settled at most once: a late answer or rerun never settles it again.
SettledOnce == \A r \in Reads : settles[r] <= 1

\* A read is asked alone at most once.
OneRerun == \A r \in Reads : reruns[r] <= 1

\* Once the request went away, no read is left unsettled: none waits for a send that never comes.
AbortStopsAll == aborted => Unsettled = {}

\* A cancel after the stream's end stops nothing: a refresh still in flight finishes.
EndIsFinal == stopper = "stream" => ~closed

\* A read fails only by itself: as itself only when its call held it alone (or it went straight
\* to the host), by its rerun only once asked alone, else by its deadline or the abort.
NoInnocentFailure ==
    \A r \in Reads :
        /\ (by[r] = "self") => Cardinality(group[r]) <= 1
        /\ (by[r] = "rerun") => reruns[r] = 1

\* A read is stopped only when the request went away or the stream was cancelled.
AbortOnlyByStop == \A r \in Reads : (by[r] = "abort") => aborted

\* A read that failed is settled; one answered has no failure.
Consistent == \A r \in Reads : (st[r] = "failed") <=> (by[r] /= "none")

\* Every read asked settles, whatever the host does (it may never answer): by its answer, its
\* failure, its deadline or the abort.
Settles == \A r \in Reads : (st[r] /= "idle") ~> (st[r] \in Terminal)

\* The stream's end leaves nothing queued: what was queued was sent.
NothingQueuedAfterClose == closed => Queued = {}

====
