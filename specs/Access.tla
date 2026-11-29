---- MODULE Access ----
(***************************************************************************)
(* Filter trees and the access kernel: what a viewer can see through a     *)
(* tile. It mirrors packages/core/src/oracle/tree.ts and effectiveFilter.  *)
(* The filter that runs is always                                          *)
(*   tenant AND policy AND every lock AND every required filter            *)
(*   AND the query AND every plugin addition                               *)
(***************************************************************************)
EXTENDS Values

\* A filter: [k |-> "leaf", member, op, values], [k |-> "not", f], [k |-> "all" | "any", fs].
RECURSIVE Eval(_, _)
Eval(row, f) ==
    CASE f.k = "leaf" -> Leaf(f.op, row[f.member], f.values)
      [] f.k = "not" -> ~Eval(row, f.f)
      [] f.k = "all" -> \A i \in 1..Len(f.fs) : Eval(row, f.fs[i])
      [] f.k = "any" -> \E i \in 1..Len(f.fs) : Eval(row, f.fs[i])

Not(f) == [k |-> "not", f |-> f]
All(fs) == [k |-> "all", fs |-> fs]
Any(fs) == [k |-> "any", fs |-> fs]

\* c = [tenant, policy, locks, required, query, deltas]; locks, required and deltas are sequences.
Parts(c) == <<c.tenant, c.policy>> \o c.locks \o c.required \o <<c.query>> \o c.deltas

\* The filter that runs.
Effective(c) == All(Parts(c))

Visible(c, row) == Eval(row, Effective(c))

AllPass(row, fs) == \A i \in 1..Len(fs) : Eval(row, fs[i])

(***************************************************************************)
(* Theorems, checked on every composition C, filter F and row R given.    *)
(***************************************************************************)
DoubleNegation(F, R) == \A f \in F, row \in R : Eval(row, Not(Not(f))) = Eval(row, f)
DeMorgan(F, R) ==
    \A f, g \in F, row \in R :
        /\ Eval(row, Not(All(<<f, g>>))) = Eval(row, Any(<<Not(f), Not(g)>>))
        /\ Eval(row, Not(Any(<<f, g>>))) = Eval(row, All(<<Not(f), Not(g)>>))

\* TENANCY, ROW POLICY, LOCKS, REQUIRED: a visible row passes every one of them,
\* whatever the query and the plugins are (C spans the queries and plugin filters).
NoRowEscapes(C, R) ==
    \A c \in C, row \in R : Visible(c, row) =>
        /\ Eval(row, c.tenant)
        /\ Eval(row, c.policy)
        /\ AllPass(row, c.locks)
        /\ AllPass(row, c.required)

\* PLUGINS ONLY NARROW: a row visible with plugin additions is visible without them.
PluginsOnlyNarrow(C, R) ==
    \A c \in C, row \in R : Visible(c, row) => Visible([c EXCEPT !.deltas = <<>>], row)

====
