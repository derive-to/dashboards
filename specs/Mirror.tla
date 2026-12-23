---- MODULE Mirror ----
(***************************************************************************)
(* One dashboard in two forms, both written: the library's document and   *)
(* the host's own copy of it (the `mirror` option). It models             *)
(*   packages/derive-dashboards/src/store/mirror.ts (inStep, savingWith)   *)
(*   packages/derive-dashboards/src/store/commit.ts (commit)               *)
(* The copy holds some of the document's fields (Shared); the rest only    *)
(* the library has. A field is the number of the save that last set it, 0  *)
(* at the start. Every catch-up and every save is one transaction that     *)
(* locks the copy first, so each is one action here. The host's older      *)
(* editor and its scripts write the copy at any time and know nothing of   *)
(* the library.                                                            *)
(***************************************************************************)
EXTENDS Integers

CONSTANTS Shared, OwnOnly, MaxSaves

All == Shared \cup OwnOnly

VARIABLES
    doc,    \* the library's document
    copy,   \* the host's copy
    taken,  \* the copy as it was when both were last in step; copy /= taken is `moved`
    truth,  \* what everyone's saves add up to: what a reader should see
    n       \* how many saves were made

vars == <<doc, copy, taken, truth, n>>

Part(d) == [f \in Shared |-> d[f]]
Moved == copy /= taken

Init ==
    /\ doc = [f \in All |-> 0]
    /\ copy = [f \in Shared |-> 0]
    /\ taken = copy
    /\ truth = doc
    /\ n = 0

\* The copy's saves worked out as edits (`changes`) and applied: only what they changed.
WithCopy == [f \in All |-> IF f \in Shared /\ copy[f] /= taken[f] THEN copy[f] ELSE doc[f]]

\* inStep: a read or a save that finds the copy moved takes it in, then notes both are in step.
CatchUp ==
    /\ Moved
    /\ doc' = WithCopy
    /\ taken' = copy
    /\ UNCHANGED <<copy, truth, n>>

\* savingWith and commit: with the copy locked and in step, the version and the copy are written together.
Save(f) ==
    /\ n < MaxSaves
    /\ ~Moved
    /\ doc' = [doc EXCEPT ![f] = n + 1]
    /\ copy' = Part(doc')
    /\ taken' = copy'
    /\ truth' = [truth EXCEPT ![f] = n + 1]
    /\ n' = n + 1

\* The host's own editor, or a script: it writes the copy, with no word to the library.
HostSave(f) ==
    /\ n < MaxSaves
    /\ copy' = [copy EXCEPT ![f] = n + 1]
    /\ truth' = [truth EXCEPT ![f] = n + 1]
    /\ n' = n + 1
    /\ UNCHANGED <<doc, taken>>

Next ==
    \/ CatchUp
    \/ \E f \in All : Save(f)
    \/ \E f \in Shared : HostSave(f)

Spec == Init /\ [][Next]_vars

(***************************************************************************)
(* Promises                                                                *)
(***************************************************************************)

\* What a read of the library shows: every read passes inStep first.
Read == IF Moved THEN WithCopy ELSE doc

\* The library shows every save, whichever side made it.
LibraryReadsEverySave == Read = truth

\* The host's own readers do too, at every moment, without asking the library.
HostReadsEverySave == copy = Part(truth)

====
