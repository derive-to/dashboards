---- MODULE Fields ----
(***************************************************************************)
(* Which members a viewer may read: the rule of `sensitive`, which follows *)
(* the column and not the name. It mirrors                                 *)
(* packages/core/src/model/sensitive.ts, over what reads.ts says each      *)
(* member reads.                                                           *)
(*                                                                         *)
(* A column: [source, column], a column of one source.                    *)
(*                                                                         *)
(* A member: [id, source, marked, reads, shows, marks]. `marked` is the    *)
(* model's `sensitive: true`. `reads` is the set of columns it reads.      *)
(* `shows` is the columns whose values its answers can show: a dimension   *)
(* shows what it reads; a min, max, sum, average or percentile shows the   *)
(* column it is over; a count, distinct or not, shows none. `marks` is the *)
(* columns a mark on it makes sensitive: the columns of its own source it  *)
(* reads, and for a ref (which reads a joined source's label) the columns  *)
(* of its own source its join matches rows by.                             *)
(*                                                                         *)
(* A viewer is the set of marked members the host's `access.sensitive`     *)
(* allows them.                                                            *)
(***************************************************************************)
EXTENDS Integers, Sequences

Marked(M) == {m \in M : m.marked}
Ids(M) == {m.id : m \in M}

\* The marked members a member answers to: itself when marked, and each that marks a column it shows.
Owners(M, m) == {s.id : s \in {x \in Marked(M) : x.id = m.id \/ x.marks \cap m.shows /= {}}}

\* A viewer reads a member only when the host allows them every member it answers to.
MayRead(M, allowed, m) == Owners(M, m) \subseteq allowed

\* The columns kept from a viewer: those a marked member they are not allowed marks.
Kept(M, allowed) == UNION {s.marks : s \in {x \in Marked(M) : x.id \notin allowed}}

\* The marked members that make a column sensitive: whoever reads the column some other way than
\* through a member (a row's key, the order of a page of rows) answers to each of them.
ColumnOwners(M, c) == {s.id : s \in {x \in Marked(M) : c \in x.marks}}

\* Every viewer of a model: each set of its marked members a host could allow.
Viewers(M) == SUBSET Ids(Marked(M))

(***************************************************************************)
(* Theorems, checked on every model M of a world W.                        *)
(***************************************************************************)

\* THE COLUMN RULE: a member a viewer may read shows no column kept from them.
NoColumnEscapes(W) ==
    \A M \in W : \A allowed \in Viewers(M), m \in M :
        MayRead(M, allowed, m) => m.shows \cap Kept(M, allowed) = {}

\* A marked member answers to itself, whatever it reads.
MarkedAnswersToItself(W) == \A M \in W : \A m \in M : m.marked => m.id \in Owners(M, m)

\* It only ever refuses more than the mark alone did: whoever reads a marked member is allowed it.
OnlyRefusesMore(W) ==
    \A M \in W : \A allowed \in Viewers(M), m \in M :
        (MayRead(M, allowed, m) /\ m.marked) => m.id \in allowed

\* A member that shows no column, and is not marked, is open to everyone: a count stays answerable.
CountsStayOpen(W) ==
    \A M \in W : \A m \in M : (~m.marked /\ m.shows = {}) => MayRead(M, {}, m)

\* Whoever the host allows every marked member reads every member.
AllowedEverythingReadsEverything(W) ==
    \A M \in W : \A m \in M : MayRead(M, Ids(Marked(M)), m)

\* Allowing a viewer more never takes a member away from them.
AllowingOnlyOpens(W) ==
    \A M \in W : \A a, b \in Viewers(M), m \in M :
        (a \subseteq b /\ MayRead(M, a, m)) => MayRead(M, b, m)

\* The host is only ever asked about members the model marks.
OwnersAreMarked(W) == \A M \in W : \A m \in M : Owners(M, m) \subseteq Ids(Marked(M))

\* A MARK STAYS HOME: the columns a member marks are columns of its own source.
MarksStayHome(W) == \A M \in W : \A m \in M : \A c \in m.marks : c.source = m.source

\* So a member answers to another's mark only by showing a column of that member's own source:
\* marking a field never refuses a field of another source that shows only its own columns.
NoMarkCrosses(W) ==
    \A M \in W : \A m, s \in M :
        (s.id \in Owners(M, m) /\ s.id /= m.id) => \E c \in m.shows : c.source = s.source

\* A column's owners are exactly the marked members every field that shows it answers to
\* besides itself: a key protected by its column is protected as a field on it would be.
ColumnOwnersAreOwners(W) ==
    \A M \in W : \A m \in M : \A c \in m.shows : ColumnOwners(M, c) \subseteq Owners(M, m)

====
