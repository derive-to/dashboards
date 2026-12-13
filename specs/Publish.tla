---- MODULE Publish ----
(***************************************************************************)
(* Publishing a draft, under every interleaving of authors, edits,        *)
(* retries and lost replies. It models publish() in                       *)
(* packages/derive-dashboards/src/store/publish.ts.                       *)
(*                                                                         *)
(* A publish is one transaction. Read takes what it reads (the version a  *)
(* retry already made, the draft, the head). Commit decides on those      *)
(* reads, and its writes take effect at once, each checked against the    *)
(* rows as they are then: the unique keys on dd_dashboard_version, the    *)
(* head (advanceHead) and the draft revision (advanceDraft). A unique     *)
(* violation runs the transaction again, up to Attempts times             *)
(* (inTransaction). Any reply may be lost, and a client resends the same  *)
(* request id until it hears "ok".                                        *)
(* Runs of the real endpoints are checked against it with                 *)
(* PublishConform.cfg, in                                                 *)
(* packages/derive-dashboards/test/publish-conform.test.ts.               *)
(***************************************************************************)
EXTENDS Integers, FiniteSets, TLC

CONSTANTS
    Authors,      \* who edit and publish the one dashboard
    MaxRev,       \* edits per draft
    MaxGen,       \* drafts per author (a publish closes one, an edit reopens it)
    Copies,       \* sends of one request in flight at once (a timeout resends)
    Attempts      \* inTransaction's attempts

VARIABLES
    head,      \* dd_dashboard.current_version, 0 before the first
    versions,  \* dd_dashboard_version rows and the draft review: [n, a, r, on, gen, rev, reviewed]
    draft,     \* dd_dashboard_draft per author: [state, rev, gen, closedBy]
    asked,     \* publishes the clients asked for: [a, r, expRev, expHead]
    sends,     \* transactions in flight
    heard      \* the final replies the clients received: [a, r, outcome, n]

vars == <<head, versions, draft, asked, sends, heard>>

Init ==
    /\ head = 0
    /\ versions = {}
    /\ draft = [a \in Authors |-> [state |-> "open", rev |-> 0, gen |-> 1, closedBy |-> <<>>]]
    /\ asked = {}
    /\ sends = {}
    /\ heard = {}

\* What a transaction has not read yet.
NoDraft == [state |-> "none", rev |-> 0, gen |-> 0, closedBy |-> <<>>]

\* A final reply ends a request; after RETRYABLE or silence the client sends it again.
Done(a, r) == \E h \in heard : h.a = a /\ h.r = r

\* The client runs its requests one after another (packages/react/src/draft.ts): it asks for
\* nothing new while its publish is unanswered.
Waiting(a) == \E q \in asked : q.a = a /\ ~Done(a, q.r)

\* An edit: its own transaction, which moves the draft revision. It may come from the
\* author's other tab while this one waits for its publish.
Edit(a) ==
    /\ draft[a].state = "open" /\ draft[a].rev < MaxRev
    /\ draft' = [draft EXCEPT ![a].rev = @ + 1]
    /\ UNCHANGED <<head, versions, asked, sends, heard>>

\* An edit after a publish opens the next draft.
Reopen(a) ==
    /\ ~Waiting(a)
    /\ draft[a].state = "closed" /\ draft[a].gen < MaxGen
    /\ draft' = [draft EXCEPT ![a] = [state |-> "open", rev |-> 1, gen |-> @.gen + 1, closedBy |-> <<>>]]
    /\ UNCHANGED <<head, versions, asked, sends, heard>>

\* The client asks to publish what it shows: this revision on this head. Like the shipped
\* client (packages/react/src/draft.ts), it names the request ${author}:${generation}:${revision}.
Ask(a) ==
    /\ draft[a].state = "open"
    /\ ~Waiting(a)
    /\ asked' = asked \cup {[a |-> a, r |-> <<a, draft[a].gen, draft[a].rev>>,
                             expRev |-> draft[a].rev, expHead |-> head]}
    /\ UNCHANGED <<head, versions, draft, sends, heard>>

\* It sends the request, and sends it again (copy k) until it hears "ok".
Send(q, k) ==
    /\ ~Done(q.a, q.r)
    /\ ~\E s \in sends : s.a = q.a /\ s.r = q.r /\ s.k = k
    /\ sends' = sends \cup {[a |-> q.a, r |-> q.r, k |-> k, st |-> "start", try |-> 1,
                             expRev |-> q.expRev, expHead |-> q.expHead, reviewed |-> draft[q.a].state = "open",
                             mine |-> {}, d |-> NoDraft, h |-> 0]}
    /\ UNCHANGED <<head, versions, draft, asked, heard>>

\* Read: the version this request already made (earlier()), the draft, the head.
Read(s) ==
    /\ s.st = "start"
    /\ sends' = (sends \ {s}) \cup {[s EXCEPT !.st = "read", !.d = draft[s.a], !.h = head,
                    !.mine = {v \in versions : v.a = s.a /\ v.r = s.r}]}
    /\ UNCHANGED <<head, versions, draft, asked, heard>>

\* The transaction ends: the reply reaches the client, or is lost.
Answer(s, outcome, n) ==
    /\ sends' = sends \ {s}
    /\ \/ heard' = IF outcome = "retryable" \/ Done(s.a, s.r) THEN heard   \* the first final reply counts
                   ELSE heard \cup {[a |-> s.a, r |-> s.r, outcome |-> outcome, n |-> n]}
       \/ heard' = heard

\* A unique violation: inTransaction runs it again, or answers RETRYABLE after the last try.
Again(s) ==
    IF s.try < Attempts
    THEN /\ sends' = (sends \ {s}) \cup {[s EXCEPT !.st = "start", !.try = @ + 1,
                                                !.mine = {}, !.d = NoDraft, !.h = 0]}
         /\ UNCHANGED heard
    ELSE Answer(s, "retryable", 0)

NewVersion(s) == [n |-> s.h + 1, a |-> s.a, r |-> s.r, on |-> s.h,
                  gen |-> s.d.gen, rev |-> s.d.rev, reviewed |-> s.reviewed]

\* The endpoint reviews an open draft before the store publishes it (reviewedForPublish in
\* packages/derive-dashboards/src/endpoints/drafts.ts): the generation and revision its author
\* asked on, then the head. With no open draft at review, only a retry can succeed.
Commit(s) ==
    /\ s.st = "read"
    /\ LET d == s.d IN
       CASE d.state = "open" /\ (d.gen /= s.r[2] \/ d.rev /= s.expRev) ->   \* expectDraftGeneration, expectDraftRevision
              Answer(s, "conflict", 0) /\ UNCHANGED <<head, versions, draft, asked>>
         [] d.state = "open" /\ s.h /= s.expHead ->        \* expectHead, before the store reads
              Answer(s, "review", 0) /\ UNCHANGED <<head, versions, draft, asked>>
         [] s.mine /= {} ->                                \* a retry of a publish that was made
              /\ IF d.state = "open" THEN Answer(s, "reused", 0)
                 ELSE Answer(s, "ok", (CHOOSE v \in s.mine : TRUE).n)
              /\ UNCHANGED <<head, versions, draft, asked>>
         [] d.state = "closed" /\ d.closedBy = s.r /\ s.h /= 0 ->   \* closed without edits by it
              Answer(s, "ok", s.h) /\ UNCHANGED <<head, versions, draft, asked>>
         [] d.state /= "open" \/ ~s.reviewed ->
              Answer(s, "closed", 0) /\ UNCHANGED <<head, versions, draft, asked>>
         [] d.rev /= s.expRev ->
              Answer(s, "conflict", 0) /\ UNCHANGED <<head, versions, draft, asked>>
         [] d.rev = 0 /\ s.h /= 0 ->                       \* no edits: close, make no version
              IF draft[s.a] = d
              THEN /\ draft' = [draft EXCEPT ![s.a] = [@ EXCEPT !.state = "closed", !.closedBy = s.r]]
                   /\ Answer(s, "ok", s.h) /\ UNCHANGED <<head, versions, asked>>
              ELSE Answer(s, "conflict", 0) /\ UNCHANGED <<head, versions, draft, asked>>
         [] s.h /= s.expHead ->                            \* expectHead: review the newer version
              Answer(s, "review", 0) /\ UNCHANGED <<head, versions, draft, asked>>
         [] OTHER ->
              LET takenN == \E v \in versions : v.n = s.h + 1
                  takenR == {v \in versions : v.r = s.r}
              IN IF takenN \/ takenR /= {}                 \* insertVersion: a unique key is taken
                 THEN Again(s) /\ UNCHANGED <<head, versions, draft, asked>>
                 ELSE IF head /= s.h                       \* advanceHead: someone published first
                 THEN Answer(s, "retryable", 0) /\ UNCHANGED <<head, versions, draft, asked>>
                 ELSE IF draft[s.a] /= d                   \* advanceDraft: an edit got in first
                 THEN Answer(s, "conflict", 0) /\ UNCHANGED <<head, versions, draft, asked>>
                 ELSE /\ versions' = versions \cup {NewVersion(s)}
                      /\ head' = s.h + 1
                      /\ draft' = [draft EXCEPT ![s.a] = [@ EXCEPT !.state = "closed", !.closedBy = <<>>]]
                      /\ Answer(s, "ok", s.h + 1)
                      /\ UNCHANGED asked

Next ==
    \/ \E a \in Authors : Edit(a) \/ Reopen(a) \/ Ask(a)
    \/ \E q \in asked, k \in 1..Copies : Send(q, k)
    \/ \E s \in sends : Read(s) \/ Commit(s)

Spec == Init /\ [][Next]_vars

\* Another tab can send while the draft is closed. Even if its inputs match the draft that
\* Reopen creates before Read, the endpoint never reviewed that draft.
EmptyReview(a) ==
    /\ draft[a].state = "closed" /\ draft[a].gen < MaxGen
    /\ Send([a |-> a, r |-> <<a, draft[a].gen + 1, 1>>, expRev |-> 1, expHead |-> head], 1)

ReviewSpec == Init /\ [][Next \/ (\E a \in Authors : EmptyReview(a))]_vars
OnlyReviewed == \A v \in versions : v.reviewed

\* Authors are interchangeable: check one order of each.
Symmetry == Permutations(Authors)

(***************************************************************************)
(* Promises                                                                *)
(***************************************************************************)
Numbers == {v.n : v \in versions}

\* The head is the newest version, and versions are numbered 1, 2, 3 ... with no gap.
HeadIsNewest == Numbers = 1..head /\ Cardinality(versions) = head

\* A retried publish never makes a second version.
OneVersionPerRequest ==
    \A v, w \in versions : (v.a = w.a /\ v.r = w.r) => v = w

\* Every version was built on the version it replaced: nobody published over a head they never read.
BuiltOnThePrevious == \A v \in versions : v.on = v.n - 1

\* A request that made a version is only ever answered "ok", naming that version: a retry
\* after a lost reply learns the publish happened.
AnswerIsTrue ==
    \A h \in heard, v \in versions : (v.a = h.a /\ v.r = h.r) => (h.outcome = "ok" /\ h.n = v.n)

\* No edit is lost: a draft a publish closed is exactly a published version.
PublishedWhatWasEdited ==
    \A a \in Authors : (draft[a].state = "closed" /\ draft[a].closedBy = <<>>) =>
        \E v \in versions : v.a = a /\ v.gen = draft[a].gen /\ v.rev = draft[a].rev

HeadNeverMovesBack == [][head' >= head]_head
====
