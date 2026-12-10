---- MODULE LocalQueue ----
(***************************************************************************)
(* The tile queue with local answers (packages/react/src/tile-queue.ts:    *)
(* `update`, `answerLocally`, `pump`, `took`, `fail`, `rejectBoard`),      *)
(* under every order of the viewer picking again, the local pass ending or *)
(* failing, the server answering a tile line by line, failing one stream,  *)
(* failing every tile (busy, signed out) or refusing the whole dashboard   *)
(* (a version conflict, no access), with local answers drawn or only      *)
(* checked against the server's (`onMismatch`).                            *)
(*                                                                         *)
(* Each pick is a demand of its own: its tiles are new keys, so what was   *)
(* drawn for the last one is not drawn for it, and the streams of the last *)
(* one are ended. A demand's local pass may answer the tiles the held      *)
(* slices claim; the server is asked for the rest at once, and for the     *)
(* claimed ones only once the pass ends without them. While checking,      *)
(* nothing is asked until the pass ends, no local answer is drawn, and     *)
(* each one held is told once when the server's answer differs or fails.  *)
(* A pass that a later pick overtook, or that ends after the dashboard was *)
(* refused, draws nothing.                                                 *)
(*                                                                         *)
(* The queue may ask for any tile it may ask for at any step (one stream   *)
(* or two, `nextFlight`'s order): the spec allows every such choice, and   *)
(* the conformance test (packages/react/test/local-queue-conform.test.tsx) *)
(* checks the real queue makes only steps it allows. `held` is a ghost:    *)
(* the local answers the queue keeps to check, which the test follows by   *)
(* this spec's rule and checks through what is told.                       *)
(***************************************************************************)
EXTENDS Integers, FiniteSets

CONSTANTS
    Tiles,       \* the tab's tiles
    MaxDemands   \* the picks a run moves through

VARIABLES
    demand,     \* the demand shown: 0 before the first
    checking,   \* local answers are only checked, never drawn
    board,      \* "ok", or "refused": the dashboard refused for this demand
    pending,    \* the demands whose local pass has not ended
    claims,     \* for each demand, the tiles its held slices claimed at its start
    asked,      \* <<demand, tile>> the server is asked for and has not answered
    everAsked,  \* every <<demand, tile>> the server was ever asked for
    shown,      \* each tile of the demand shown: "none", "local", "server" or "error"
    told,       \* how many times each tile of the demand shown was told (`onMismatch`)
    held        \* ghost: the local answers held to check, by tile

vars == <<demand, checking, board, pending, claims, asked, everAsked, shown, told, held>>

Demands == 1..MaxDemands
Nothing == [t \in Tiles |-> "none"]
Zero == [t \in Tiles |-> 0]

Init ==
    /\ demand = 0
    /\ checking \in BOOLEAN
    /\ board = "ok"
    /\ pending = {}
    /\ claims = [d \in Demands |-> {}]
    /\ asked = {} /\ everAsked = {}
    /\ shown = Nothing
    /\ told = Zero
    /\ held = {}

(* The tiles of demand d the queue may ask for, in state sh, pend, b, cl (`pump`): with no answer  *)
(* yet, never asked before, the dashboard not refused, and not claimed by a pass under way; while  *)
(* checking, none until the pass ends.                                                              *)
CanAsk(d, sh, pend, b, cl) ==
    {t \in Tiles :
        /\ sh[t] = "none"
        /\ <<d, t>> \notin everAsked
        /\ b = "ok"
        /\ (d \in pend => (~checking /\ t \notin cl[d]))}

(* The queue asks for some of them, or none, besides the asks in base. *)
AskSome(base, d, sh, pend, b, cl) ==
    \E S \in SUBSET CanAsk(d, sh, pend, b, cl) :
        /\ asked' = base \cup {<<d, t>> : t \in S}
        /\ everAsked' = everAsked \cup {<<d, t>> : t \in S}

(* The viewer picks again (`update`): a new demand, its own keys, the last demand's streams ended; *)
(* its local pass starts with the tiles its held slices claim, and the server is asked for others. *)
Update(c) ==
    /\ demand < MaxDemands
    /\ LET d == demand + 1
           cl == [claims EXCEPT ![d] = c]
       IN /\ demand' = d
          /\ claims' = cl
          /\ pending' = pending \cup {d}
          /\ shown' = Nothing
          /\ told' = Zero
          /\ held' = {}
          /\ board' = "ok"
          /\ AskSome({}, d, Nothing, pending \cup {d}, "ok", cl)
    /\ UNCHANGED checking

(* A local pass ends with answers for the tiles A (none where it failed). Drawing, it answers only *)
(* what its slices claimed. For the demand shown and a dashboard not refused: drawn, or held to    *)
(* check; then the server is asked for the rest. A pass a later pick overtook draws nothing.      *)
PassEnd(d, A) ==
    /\ d \in pending
    /\ ~checking => A \subseteq claims[d]
    /\ pending' = pending \ {d}
    /\ IF d = demand /\ board = "ok"
       THEN LET sh == IF checking THEN shown
                      ELSE [t \in Tiles |-> IF t \in A THEN "local" ELSE shown[t]]
            IN /\ shown' = sh
               /\ held' = IF checking THEN held \cup A ELSE held
               /\ AskSome(asked, d, sh, pending \ {d}, board, claims)
       ELSE UNCHANGED <<shown, held, asked, everAsked>>
    /\ UNCHANGED <<demand, checking, board, claims, told>>

(* The server answers one tile, or refuses it (`took`): drawn for the demand shown; a local answer *)
(* held to check it is told when the two differ or the server refused it.                          *)
Line(d, t, ok, differs) ==
    /\ <<d, t>> \in asked
    /\ LET rest == asked \ {<<d, t>>}
       IN IF d = demand /\ board = "ok"
          THEN LET sh == [shown EXCEPT ![t] = IF ok THEN "server" ELSE "error"]
               IN /\ shown' = sh
                  /\ told' = IF t \in held /\ (~ok \/ differs)
                             THEN [told EXCEPT ![t] = @ + 1] ELSE told
                  /\ held' = held \ {t}
                  /\ AskSome(rest, d, sh, pending, board, claims)
          ELSE /\ asked' = rest
               /\ UNCHANGED <<shown, told, held, everAsked>>
    /\ UNCHANGED <<demand, checking, board, pending, claims>>

(* Tells each held answer of the tiles F that it was refused (`refuseChecks`). *)
Refuse(F) ==
    /\ told' = [t \in Tiles |-> IF t \in F /\ t \in held THEN told[t] + 1 ELSE told[t]]
    /\ held' = held \ F

(* One stream fails (`fail`, a flight's own failure): its tiles with no answer show the error. *)
FailStream(F) ==
    /\ board = "ok"
    /\ F /= {} /\ \A t \in F : <<demand, t>> \in asked
    /\ LET rest == asked \ {<<demand, t>> : t \in F}
           sh == [t \in Tiles |-> IF t \in F /\ shown[t] = "none" THEN "error" ELSE shown[t]]
       IN /\ shown' = sh
          /\ Refuse(F)
          /\ AskSome(rest, demand, sh, pending, board, claims)
    /\ UNCHANGED <<demand, checking, board, pending, claims>>

(* Every tile fails (busy, signed out: `fail`, the remaining tiles): every stream ends and each *)
(* tile with no answer shows the error. The local pass is not ended: it may still draw.         *)
FailAll ==
    /\ board = "ok"
    /\ \E t \in Tiles : <<demand, t>> \in asked
    /\ shown' = [t \in Tiles |-> IF shown[t] = "none" THEN "error" ELSE shown[t]]
    /\ asked' = {}
    /\ Refuse(Tiles)
    /\ UNCHANGED <<demand, checking, board, pending, claims, everAsked>>

(* The server refuses the dashboard (`rejectBoard`: a version conflict, no access): every stream *)
(* ends, every tile shows the refusal, and the local pass under way draws nothing.              *)
Reject ==
    /\ board = "ok"
    /\ \E t \in Tiles : <<demand, t>> \in asked
    /\ board' = "refused"
    /\ shown' = [t \in Tiles |-> "error"]
    /\ asked' = {}
    /\ Refuse(Tiles)
    /\ UNCHANGED <<demand, checking, pending, claims, everAsked>>

(* The queue asks for a tile it may ask for. *)
Ask ==
    \E t \in CanAsk(demand, shown, pending, board, claims) :
        /\ asked' = asked \cup {<<demand, t>>}
        /\ everAsked' = everAsked \cup {<<demand, t>>}
        /\ UNCHANGED <<demand, checking, board, pending, claims, shown, told, held>>

Done == (\A t \in Tiles : shown[t] /= "none") /\ pending = {} /\ asked = {} /\ UNCHANGED vars

Next ==
    \/ \E c \in SUBSET Tiles : Update(c)
    \/ \E d \in Demands, A \in SUBSET Tiles : PassEnd(d, A)
    \/ \E d \in Demands, t \in Tiles, ok \in BOOLEAN, differs \in BOOLEAN : Line(d, t, ok, differs)
    \/ \E F \in SUBSET Tiles : FailStream(F)
    \/ FailAll \/ Reject \/ Ask \/ Done

(* Each pass ends, the server answers what it is asked for, and the queue asks for what it may. *)
Spec ==
    /\ Init /\ [][Next]_vars
    /\ WF_vars(\E d \in Demands : PassEnd(d, {}))
    /\ WF_vars(\E d \in Demands, t \in Tiles : Line(d, t, TRUE, FALSE))
    /\ WF_vars(Ask)

\* ------------------------------------------------------------------------
\* Promises

\* A refused dashboard shows the refusal on every tile: a local pass that ends after it draws nothing.
RefusalStands == board = "refused" => \A t \in Tiles : shown[t] = "error"

\* While checking, no local answer is drawn.
NoLocalWhileChecking == checking => \A t \in Tiles : shown[t] /= "local"

\* A tile the local pass under way may answer is not asked of the server; while checking, none is.
ClaimedNotAsked ==
    (demand \in pending /\ board = "ok") =>
        \A t \in Tiles : <<demand, t>> \in everAsked => (~checking /\ t \notin claims[demand])

\* A local answer drawn is one the held slices claimed for this demand.
LocalClaimed == \A t \in Tiles : shown[t] = "local" => t \in claims[demand]

\* Each tile's local answer is told at most once.
ToldOnce == \A t \in Tiles : told[t] <= 1

\* Once the viewer stops picking, every tile shows an answer or an error.
Settles == <>[](demand > 0 => \A t \in Tiles : shown[t] /= "none")

====
