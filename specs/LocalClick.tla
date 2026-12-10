---- MODULE LocalClick ----
(***************************************************************************)
(* A click on a tile answered in the browser, under every order of the     *)
(* viewer picking again, the server answering, refusing or failing the     *)
(* tile asked for, the group clicked being gone from the server's answer,  *)
(* and the dashboard closing. It models the tile queue's `serve`, `took`   *)
(* and `unanswered` (packages/react/src/tile-queue.ts), the board's        *)
(* clicks and waiting tiles (`useDrillHost`, `useWaiting` in               *)
(* packages/react/src/drill/board.tsx) and `openServed`                    *)
(* (packages/react/src/drill/host.tsx).                                    *)
(*                                                                         *)
(* A local answer's marks draw with a drill of its own; a click on one is  *)
(* kept by the board, the tile shown busy, and the server asked for the    *)
(* tile. The server's sealed answer of it opens the drill on the group     *)
(* clicked, if it still has it. A refusal or a failed request keeps the    *)
(* local answer drawn and tells the board, which drops the click; new      *)
(* picks drop a click on the old ones; a new answer of the tile takes it.  *)
(***************************************************************************)
EXTENDS Integers

CONSTANTS Picks   \* the picks a viewer may move between

None == "none"

VARIABLES
    shown,    \* the picks shown; None once the dashboard closed
    drawn,    \* the tile's answer drawn: [by: local, server or error; picks]
    asking,   \* the server asked for the tile: the picks it was asked under, or None
    click,    \* the click the board keeps: the picks it was made under, or None
    waiting,  \* the tile is shown busy
    opened,   \* the drill opened: [click, answer] picks, or None for each
    said      \* how many times a click that opened nothing was said

vars == <<shown, drawn, asking, click, waiting, opened, said>>

Init ==
    /\ shown \in Picks
    /\ drawn = [by |-> "local", picks |-> shown]
    /\ asking = None
    /\ click = None
    /\ waiting = FALSE
    /\ opened = [click |-> None, answer |-> None]
    /\ said = 0

\* The board is told the click opened nothing (`lost`, `missed`): it drops it, and says so.
Missed ==
    /\ click' = None /\ waiting' = FALSE /\ said' = said + 1

\* A click on the tile's mark, while it is drawn from the browser (`servedOnClick`, `serve`).
Click ==
    /\ shown /= None /\ drawn.by = "local"
    /\ click' = shown /\ waiting' = TRUE
    /\ asking' = shown
    /\ UNCHANGED <<shown, drawn, opened, said>>

\* New picks: a click under the old ones is dropped (`update`: a served tile no longer wanted is
\* unanswered), and the tile is drawn again from the browser, or waits for the server.
Pick(p, local) ==
    /\ shown /= None /\ p /= shown
    /\ shown' = p
    /\ drawn' = IF local THEN [by |-> "local", picks |-> p] ELSE drawn
    /\ asking' = IF local THEN None ELSE p
    /\ IF click /= None THEN Missed ELSE UNCHANGED <<click, waiting, said>>
    /\ UNCHANGED opened

\* The server's sealed answer of the tile asked for: drawn, and the click on it taken. It opens on
\* the group clicked where the answer still has it (`resealed`), else it is said to have opened
\* nothing (`missed`).
Answer(found) ==
    /\ asking /= None /\ asking = shown
    /\ drawn' = [by |-> "server", picks |-> asking]
    /\ asking' = None
    /\ IF click /= None /\ found
       THEN /\ opened' = [click |-> click, answer |-> asking]
            /\ click' = None /\ waiting' = FALSE
            /\ UNCHANGED said
       ELSE /\ IF click /= None THEN Missed ELSE UNCHANGED <<click, waiting, said>>
            /\ UNCHANGED opened
    /\ UNCHANGED shown

\* The server refuses the tile, or its request fails: the local answer stays drawn (`took`,
\* `unanswered`), and the board is told.
Refused ==
    /\ asking /= None
    /\ asking' = None
    /\ IF click /= None THEN Missed ELSE UNCHANGED <<click, waiting, said>>
    /\ UNCHANGED <<shown, drawn, opened>>

\* The dashboard closes (`stop`): every tile asked for is unanswered, and its click dropped.
Close ==
    /\ shown /= None
    /\ shown' = None /\ asking' = None
    /\ IF click /= None THEN Missed ELSE UNCHANGED <<click, waiting, said>>
    /\ UNCHANGED <<drawn, opened>>

Done == shown = None /\ UNCHANGED vars

Next ==
    \/ Click
    \/ \E p \in Picks, local \in BOOLEAN : Pick(p, local)
    \/ \E found \in BOOLEAN : Answer(found)
    \/ Refused \/ Close \/ Done

\* The server answers or refuses the tile asked for, in time.
Spec ==
    /\ Init /\ [][Next]_vars
    /\ WF_vars(\E found \in BOOLEAN : Answer(found))
    /\ WF_vars(Refused)

\* A bound on the clicks said, for the model to end.
Bounded == said <= 3

\* ------------------------------------------------------------------------
\* Promises

\* A drill opens only on the server's answer under the picks the click was made under.
OpensOnItsPicks == opened.click /= None => opened.click = opened.answer

\* A tile drawn from the browser is never drawn over with a refusal of a request made for a click.
LocalKept == drawn.by /= "error"

\* The tile is busy exactly while a click on it waits.
BusyWhileWaiting == waiting <=> click /= None

\* Every click ends: it opens, or the viewer is told it opened nothing.
ClickEnds == (click /= None) ~> (click = None)

====
