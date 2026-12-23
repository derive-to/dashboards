---- MODULE Drafts ----
(***************************************************************************)
(* One author's draft of a dashboard under edits from several tabs, lost  *)
(* replies, retries, undo, discard and reopening. It models               *)
(*   packages/derive-dashboards/src/store/drafts.ts   (startDraft)         *)
(*   packages/derive-dashboards/src/store/apply.ts    (applyDraft)         *)
(*   packages/derive-dashboards/src/store/undo.ts     (undo)               *)
(*   packages/derive-dashboards/src/store/discard.ts  (discardDraft)       *)
(*   packages/derive-dashboards/src/store/rows.ts     (openDraft, the CAS) *)
(* Each store call is one transaction under advanceDraft's CAS on          *)
(* (generation, revision, open), so each is one action here. A batch is    *)
(* one command; the client gives every command a fresh id                  *)
(* (packages/react/src/draft.ts) and sends the draft generation it         *)
(* edits. A tab may hold any generation and revision the draft has had.    *)
(* A retry resends a batch exactly as it was first sent.                   *)
(* A step is what Undo takes back: a batch starts one or, naming itself    *)
(* as the last did, goes on with it (goesOn): typing is one step.          *)
(* Undoing several steps at once is this Undo several times.               *)
(* Narrowing: a dashboard that was published at least once, so discard    *)
(* keeps the row and the draft can reopen (an unpublished one is deleted). *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS Cmds, MaxGen, MaxRev

VARIABLES
    gen,    \* the draft's generation: +1 each time it reopens after a discard
    rev,    \* its revision: +1 per applied batch and per undo
    open,
    kept,   \* the stored commands, in order: [c, g, r, at, s], made against (g, r), applied at revision at, part of step s
    doc,    \* the widgets of the draft's document (each command adds the widget it names)
    sent,   \* every batch a tab has sent, [c, g, r]; a retry sends one of them again
    seen,   \* every (generation, revision) the draft has had: what a tab may still hold
    heard   \* every answer to a batch: [c, ok, inDraft], inDraft = the command is in the draft then

vars == <<gen, rev, open, kept, doc, sent, seen, heard>>

Ids(s) == {s[i].c : i \in 1..Len(s)}
InDraft(c) == c \in Ids(kept)
SentIds == {s.c : s \in sent}

Init ==
    /\ gen = 1
    /\ rev = 0
    /\ open = TRUE
    /\ kept = <<>>
    /\ doc = {}
    /\ sent = {}
    /\ seen = {[g |-> 1, r |-> 0]}
    /\ heard = {}

Answer(c, ok, inDraft) == heard' = heard \cup {[c |-> c, ok |-> ok, inDraft |-> inDraft]}

\* The step a batch is part of: the last one it goes on with, or one of its own.
StepOf(goesOn) == IF goesOn /\ kept /= <<>> THEN kept[Len(kept)].s ELSE rev + 1

\* applyDraft: openDraft (open, generation), the batch's ids looked up, then the revision CAS.
Send(c, g, r, goesOn) ==
    LET s == [c |-> c, g |-> g, r |-> r]
        known == InDraft(c)
    IN
    /\ \/ s \in sent
       \/ c \notin SentIds /\ [g |-> g, r |-> r] \in seen
    /\ sent' = sent \cup {s}
    /\ IF ~open \/ g /= gen THEN
            /\ Answer(c, FALSE, known)
            /\ UNCHANGED <<gen, rev, open, kept, doc, seen>>
       ELSE IF known THEN
            /\ Answer(c, TRUE, TRUE)
            /\ UNCHANGED <<gen, rev, open, kept, doc, seen>>
       ELSE IF rev /= r THEN
            /\ Answer(c, FALSE, known)
            /\ UNCHANGED <<gen, rev, open, kept, doc, seen>>
       ELSE
            /\ rev' = rev + 1
            /\ kept' = Append(kept, [c |-> c, g |-> g, r |-> r, at |-> rev + 1, s |-> StepOf(goesOn)])
            /\ doc' = doc \cup {c}
            /\ seen' = seen \cup {[g |-> gen, r |-> rev + 1]}
            /\ Answer(c, TRUE, TRUE)
            /\ UNCHANGED <<gen, open>>

\* undo: openDraft, the revision CAS, then the last step's commands rebuilt away and deleted.
Last == IF kept = <<>> THEN 0 ELSE kept[Len(kept)].s
Undo(g, r) ==
    /\ [g |-> g, r |-> r] \in seen
    /\ IF open /\ g = gen /\ rev = r /\ kept /= <<>> THEN
            LET remaining == SelectSeq(kept, LAMBDA k : k.s /= Last)
            IN
            /\ doc' = Ids(remaining)
            /\ kept' = remaining
            /\ rev' = rev + 1
            /\ seen' = seen \cup {[g |-> gen, r |-> rev + 1]}
            /\ UNCHANGED <<gen, open, sent, heard>>
       ELSE UNCHANGED vars

\* discardDraft: openDraft, the revision CAS, then closed with its commands deleted.
Discard(g, r) ==
    /\ [g |-> g, r |-> r] \in seen
    /\ IF open /\ g = gen /\ rev = r THEN
            /\ open' = FALSE
            /\ kept' = <<>>
            /\ doc' = {}
            /\ UNCHANGED <<gen, rev, sent, seen, heard>>
       ELSE UNCHANGED vars

\* startDraft: the open draft as it is, or a closed one reopened as the next generation.
Start ==
    IF open THEN UNCHANGED vars
    ELSE
        /\ open' = TRUE
        /\ gen' = gen + 1
        /\ rev' = 0
        /\ seen' = seen \cup {[g |-> gen + 1, r |-> 0]}
        /\ UNCHANGED <<kept, doc, sent, heard>>

\* A tab's batch names a (generation, revision) the draft has had; the constant ranges are what
\* `everystate conform` needs to name an action, the `seen` checks keep each step honest.
Next ==
    \/ \E c \in Cmds, g \in 1..MaxGen, r \in 0..MaxRev, goesOn \in BOOLEAN : Send(c, g, r, goesOn)
    \/ \E g \in 1..MaxGen, r \in 0..MaxRev : Undo(g, r)
    \/ \E g \in 1..MaxGen, r \in 0..MaxRev : Discard(g, r)
    \/ Start

Spec == Init /\ [][Next]_vars

\* The model checker stops at these bounds; a recorded run of the real store is checked without them.
Bounded == gen <= MaxGen /\ rev <= MaxRev

(***************************************************************************)
(* Promises                                                                *)
(***************************************************************************)

\* The draft is its stored commands applied: what undo rebuilds from is what the author sees.
DocIsReplay == doc = Ids(kept)

\* Each command is in the draft once, however often it was retried.
CommandsOnce == Len(kept) = Cardinality(Ids(kept))

\* An edit made before a discard never lands in the draft that reopened after it.
NoEditFromAnEarlierDraft == \A i \in 1..Len(kept) : kept[i].g = gen

\* Each batch was made against the revision it was applied on: no tab's edit lands over one it did not see.
BuiltOnWhatItSaw == \A i \in 1..Len(kept) : kept[i].r + 1 = kept[i].at

\* Steps stand in the order they were made, each whole: what Undo takes back is the newest one's edits only.
StepsInOrder == \A i \in 1..Len(kept) - 1 :
    \/ kept[i].s = kept[i + 1].s
    \/ kept[i].at < kept[i + 1].s

\* An answer is true when it is given: "applied" means the edit is in the draft, "refused" that it is not.
AnswerIsTrue == \A h \in heard : h.ok = h.inDraft

====
