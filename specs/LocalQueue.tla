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
(* Each pick is a demand of its own. A tile whose query the pick does not *)
(* change keeps its key (`key`): what it shows and the stream asking for   *)
(* it carry over; every other tile gets a new key and shows nothing yet.   *)
(* A line for a key no longer shown draws nothing (`TileStore.put`). A     *)
(* demand's local pass may answer the tiles it found with no answer and    *)
(* no stream asking (`miss`), of those the tiles the held slices claim;    *)
(* the server is asked for the rest at once, and for the claimed ones only *)
(* once the pass ends without them. While checking, none of them is asked  *)
(* until the pass ends, no local answer is drawn, and each one held is     *)
(* told once when the server's answer differs or fails. A pass that a      *)
(* later pick overtook, or that ends after the dashboard was refused,      *)
(* draws nothing; nor does it draw over, or hold to check, a tile the      *)
(* server answered while it ran.                                           *)
(*                                                                         *)
(* The queue may ask for any tile it may ask for at any step (one stream   *)
(* or two, `nextFlight`'s order): the spec allows every such choice, and   *)
(* the conformance test (packages/react/test/local-queue-conform.test.tsx) *)
(* checks the real queue makes only steps it allows. The real queue asks   *)
(* through at most two streams (`pump`): a subset of these steps. `held`   *)
(* and `lined` are ghosts: the local answers the queue keeps to check, and *)
(* the keys the server has answered, which the test follows by this spec's *)
(* rules and checks through what is told and shown. Settles assumes the    *)
(* server answers or fails each stream it is sent (its query deadline,     *)
(* `QUERY_TIMEOUT`).                                                       *)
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
    miss,       \* for each demand, the tiles its pass may answer: no answer and no stream asking
    key,        \* each tile's key: the demand it was made for, kept while its query is
    asked,      \* <<key, tile>> the server is asked for and has not answered
    everAsked,  \* every <<key, tile>> the server was ever asked for
    shown,      \* each tile's key shown: "none", "local", "server" or "error"
    told,       \* how many times each tile's key was told (`onMismatch`)
    held,       \* ghost: the local answers held to check, by tile
    lined       \* ghost: every <<key, tile>> the server answered or refused while shown

vars == <<demand, checking, board, pending, claims, miss, key, asked, everAsked, shown, told,
          held, lined>>

Demands == 1..MaxDemands
Keys == 0..MaxDemands
Nothing == [t \in Tiles |-> "none"]
Zero == [t \in Tiles |-> 0]

Init ==
    /\ demand = 0
    /\ checking \in BOOLEAN
    /\ board = "ok"
    /\ pending = {}
    /\ claims = [d \in Demands |-> {}]
    /\ miss = [d \in Demands |-> {}]
    /\ key = [t \in Tiles |-> 0]
    /\ asked = {} /\ everAsked = {} /\ lined = {}
    /\ shown = Nothing
    /\ told = Zero
    /\ held = {}

(* The tiles the queue may ask for under demand d, in state sh, ky, pend, b, cl, mi (`pump`): with *)
(* no answer yet, their key never asked before, the dashboard not refused, and not one the pass    *)
(* under way may answer and claimed; while checking, none the pass may answer until it ends.       *)
CanAsk(d, sh, ky, pend, b, cl, mi) ==
    {t \in Tiles :
        /\ sh[t] = "none"
        /\ <<ky[t], t>> \notin everAsked
        /\ b = "ok"
        /\ ((d \in pend /\ t \in mi[d]) => (~checking /\ t \notin cl[d]))}

(* The queue asks for some of them, or none, besides the asks in base. *)
AskSome(base, d, sh, ky, pend, b, cl, mi) ==
    \E S \in SUBSET CanAsk(d, sh, ky, pend, b, cl, mi) :
        /\ asked' = base \cup {<<ky[t], t>> : t \in S}
        /\ everAsked' = everAsked \cup {<<ky[t], t>> : t \in S}

(* The viewer picks again (`update`): a new demand; the tiles K keep their keys and what they      *)
(* show; the rest get new keys. A stream still asking for a kept tile goes on (with its other      *)
(* asks); the others may end: the asks left are some B with every kept one. Its local pass starts  *)
(* on the tiles with no answer and no stream asking, with those of them its held slices claim (c);  *)
(* the server is asked for others.                                                                  *)
Update(c, K) ==
    /\ demand < MaxDemands
    /\ demand = 0 => K = {}
    /\ LET d == demand + 1
           ky == [t \in Tiles |-> IF t \in K THEN key[t] ELSE d]
           sh == [t \in Tiles |-> IF t \in K THEN shown[t] ELSE "none"]
           mi == [miss EXCEPT ![d] = {t \in Tiles : sh[t] = "none" /\ <<ky[t], t>> \notin asked}]
           cl == [claims EXCEPT ![d] = c \cap mi[d]]
       IN /\ demand' = d
          /\ key' = ky
          /\ miss' = mi
          /\ claims' = cl
          /\ pending' = pending \cup {d}
          /\ shown' = sh
          /\ told' = [t \in Tiles |-> IF t \in K THEN told[t] ELSE 0]
          /\ held' = held \cap K
          /\ board' = "ok"
          /\ \E B \in SUBSET asked :
                /\ {<<k, t>> \in asked : t \in K /\ k = key[t] /\ sh[t] = "none"} \subseteq B
                /\ AskSome(B, d, sh, ky, pending \cup {d}, "ok", cl, mi)
    /\ UNCHANGED <<checking, lined>>

(* A local pass ends with answers for the tiles A (none where it failed), of those it may answer;  *)
(* drawing, only what its slices claimed. For the demand shown and a dashboard not refused, each   *)
(* still with no answer is drawn, or held to check; then the server is asked for the rest. A pass  *)
(* a later pick overtook draws nothing.                                                             *)
PassEnd(d, A) ==
    /\ d \in pending
    /\ A \subseteq miss[d]
    /\ ~checking => A \subseteq claims[d]
    /\ pending' = pending \ {d}
    /\ IF d = demand /\ board = "ok"
       THEN LET new == {t \in A : shown[t] = "none"}
                sh == IF checking THEN shown
                      ELSE [t \in Tiles |-> IF t \in new THEN "local" ELSE shown[t]]
            IN /\ shown' = sh
               /\ held' = IF checking THEN held \cup new ELSE held
               /\ AskSome(asked, d, sh, key, pending \ {d}, board, claims, miss)
       ELSE UNCHANGED <<shown, held, asked, everAsked>>
    /\ UNCHANGED <<demand, checking, board, claims, miss, key, told, lined>>

(* The server answers one key, or refuses it (`took`): drawn while it is the tile's key and the    *)
(* dashboard stands; a local answer held to check it is told when the two differ or the server    *)
(* refused it. Either way the queue may ask for more.                                             *)
Line(k, t, ok, differs) ==
    /\ <<k, t>> \in asked
    /\ LET rest == asked \ {<<k, t>>}
       IN IF k = key[t] /\ board = "ok"
          THEN LET sh == [shown EXCEPT ![t] = IF ok THEN "server" ELSE "error"]
               IN /\ shown' = sh
                  /\ told' = IF t \in held /\ (~ok \/ differs)
                             THEN [told EXCEPT ![t] = @ + 1] ELSE told
                  /\ held' = held \ {t}
                  /\ lined' = lined \cup {<<k, t>>}
                  /\ AskSome(rest, demand, sh, key, pending, board, claims, miss)
          ELSE /\ UNCHANGED <<shown, told, held, lined>>
               /\ AskSome(rest, demand, shown, key, pending, board, claims, miss)
    /\ UNCHANGED <<demand, checking, board, pending, claims, miss, key>>

(* Tells each held answer of the tiles F that it was refused (`refuseChecks`). *)
Refuse(F) ==
    /\ told' = [t \in Tiles |-> IF t \in F /\ t \in held THEN told[t] + 1 ELSE told[t]]
    /\ held' = held \ F

(* One stream fails (`fail`, a flight's own failure) with the keys P it had not answered: the     *)
(* tiles of those still shown with no answer show the error.                                      *)
FailStream(P) ==
    /\ board = "ok"
    /\ P /= {} /\ P \subseteq asked
    /\ LET F == {t \in Tiles : <<key[t], t>> \in P}
           sh == [t \in Tiles |-> IF t \in F /\ shown[t] = "none" THEN "error" ELSE shown[t]]
       IN /\ shown' = sh
          /\ Refuse(F)
          /\ AskSome(asked \ P, demand, sh, key, pending, board, claims, miss)
    /\ UNCHANGED <<demand, checking, board, pending, claims, miss, key, lined>>

(* Every tile fails (busy, signed out: `fail`, the remaining tiles): every stream ends and each *)
(* tile with no answer shows the error. The local pass is not ended: it may still draw.         *)
FailAll ==
    /\ board = "ok"
    /\ asked /= {}
    /\ shown' = [t \in Tiles |-> IF shown[t] = "none" THEN "error" ELSE shown[t]]
    /\ asked' = {}
    /\ Refuse(Tiles)
    /\ UNCHANGED <<demand, checking, board, pending, claims, miss, key, everAsked, lined>>

(* The server refuses the dashboard (`rejectBoard`: a version conflict, by status or on a line; no *)
(* access): every held answer is told, every stream ends, every tile shows the refusal, and the    *)
(* local pass under way draws nothing.                                                             *)
Reject ==
    /\ board = "ok"
    /\ asked /= {}
    /\ board' = "refused"
    /\ shown' = [t \in Tiles |-> "error"]
    /\ asked' = {}
    /\ Refuse(Tiles)
    /\ UNCHANGED <<demand, checking, pending, claims, miss, key, everAsked, lined>>

(* The queue asks for a tile it may ask for. *)
Ask ==
    /\ \E t \in CanAsk(demand, shown, key, pending, board, claims, miss) :
        /\ asked' = asked \cup {<<key[t], t>>}
        /\ everAsked' = everAsked \cup {<<key[t], t>>}
    /\ UNCHANGED <<demand, checking, board, pending, claims, miss, key, shown, told, held, lined>>

Done == (\A t \in Tiles : shown[t] /= "none") /\ pending = {} /\ asked = {} /\ UNCHANGED vars

Next ==
    \/ \E c \in SUBSET Tiles, K \in SUBSET Tiles : Update(c, K)
    \/ \E d \in Demands, A \in SUBSET Tiles : PassEnd(d, A)
    \/ \E k \in Keys, t \in Tiles, ok \in BOOLEAN, differs \in BOOLEAN : Line(k, t, ok, differs)
    \/ \E P \in SUBSET (Keys \X Tiles) : FailStream(P)
    \/ FailAll \/ Reject \/ Ask \/ Done

(* Each pass ends, the server answers what it is asked for, and the queue asks for what it may. *)
Spec ==
    /\ Init /\ [][Next]_vars
    /\ WF_vars(\E d \in Demands : PassEnd(d, {}))
    /\ WF_vars(\E k \in Keys, t \in Tiles : Line(k, t, TRUE, FALSE))
    /\ WF_vars(Ask)

\* ------------------------------------------------------------------------
\* Promises

\* A refused dashboard shows the refusal on every tile: a local pass that ends after it draws nothing.
RefusalStands == board = "refused" => \A t \in Tiles : shown[t] = "error"

\* While checking, no local answer is drawn.
NoLocalWhileChecking == checking => \A t \in Tiles : shown[t] /= "local"

\* A tile the local pass under way may answer is not asked of the server while it is claimed; while
\* checking, none is.
ClaimedNotAsked ==
    (demand \in pending /\ board = "ok") =>
        \A t \in miss[demand] :
            <<key[t], t>> \in everAsked => (~checking /\ t \notin claims[demand])

\* A local answer drawn is one a pass's held slices claimed for the tile's key.
LocalClaimed ==
    \A t \in Tiles : shown[t] = "local" => \E d \in Demands : t \in claims[d] /\ key[t] <= d

\* A local answer never replaces the server's: a key the server answered shows the server's.
NoLocalOverServer == \A t \in Tiles : shown[t] = "local" => <<key[t], t>> \notin lined

\* An answer held to check is of a tile the server has yet to answer: its line will compare it.
HeldAwaited == \A t \in held : shown[t] = "none" /\ <<key[t], t>> \notin lined

\* Each tile's local answer is told at most once.
ToldOnce == \A t \in Tiles : told[t] <= 1

\* Once the viewer stops picking, every tile shows an answer or an error.
Settles == <>[](demand > 0 => \A t \in Tiles : shown[t] /= "none")

====
