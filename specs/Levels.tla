---- MODULE Levels ----
(***************************************************************************)
(* Totals and Other. A grouped query shows the top groups and folds every *)
(* other row into Other. Whatever groups are kept, the kept rows and      *)
(* Other partition the input, so for an additive measure they add up to   *)
(* the total exactly. The oracle (packages/core/src/oracle/levels.ts)     *)
(* builds Other from the rows not kept, which is Other below.             *)
(***************************************************************************)
EXTENDS Integers, Sequences, FiniteSets

CONSTANTS Values, MaxRows

RECURSIVE Sum(_)
Sum(s) == IF s = <<>> THEN 0 ELSE Head(s) + Sum(Tail(s))

\* keep is the set of the kept rows' ids.
Kept(rows, keep) == SelectSeq(rows, LAMBDA r : r.id \in keep)
Other(rows, keep) == SelectSeq(rows, LAMBDA r : r.id \notin keep)

\* Every list of up to MaxRows rows. A row is [id, value]: ids keep equal values apart.
Lists == UNION {[1..n -> Values] : n \in 0..MaxRows}
Rows(vs) == [i \in 1..Len(vs) |-> [id |-> i, value |-> vs[i]]]
ValuesOf(rows) == [i \in 1..Len(rows) |-> rows[i].value]

\* Every row is either kept or in Other, never both, never neither.
ASSUME \A vs \in Lists, keep \in SUBSET (1..MaxRows) :
    LET rows == Rows(vs) IN Len(Kept(rows, keep)) + Len(Other(rows, keep)) = Len(rows)

\* ADDITIVE MEASURES: the kept rows' sum plus Other's sum is the total, for any choice of groups.
ASSUME \A vs \in Lists, keep \in SUBSET (1..MaxRows) :
    LET rows == Rows(vs)
    IN Sum(ValuesOf(Kept(rows, keep))) + Sum(ValuesOf(Other(rows, keep))) = Sum(vs)

\* Keeping the top N never keeps more than N groups.
ASSUME \A vs \in Lists, n \in 0..MaxRows : Len(SubSeq(vs, 1, IF n < Len(vs) THEN n ELSE Len(vs))) <= n
====
