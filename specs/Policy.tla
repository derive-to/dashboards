---- MODULE Policy ----
(***************************************************************************)
(* Row policies: which rule applies to a principal, and what it allows.    *)
(* It mirrors packages/core/src/policy/match.ts and bind.ts. A policy      *)
(* filter is modelled by what binding cares about: the viewer values it    *)
(* needs. What the bound filter does to rows is the subject of Access.tla. *)
(*                                                                         *)
(* A rule: [name, channels, roles, attr, allow]. name, channels, roles     *)
(* and attr are optional: <<>> when absent, <<x>> when given. allow is     *)
(* [k |-> "all" | "none" | "filter", needs |-> a set of refs], a ref is    *)
(* [k |-> "id" | "roles" | "attr", key].                                   *)
(* A principal: [k |-> "user" | "public_link" | "server", id, roles,      *)
(* attrs, rule].                                                           *)
(***************************************************************************)
EXTENDS Integers, Sequences

AllRows == [k |-> "all", rule |-> -1]
NoRows == [k |-> "none", rule |-> -1]
RuleFilter(i) == [k |-> "filter", rule |-> i]

\* A rule that names no channel is a rule for users only.
ChannelList(r) == IF r.channels = <<>> THEN {"user"} ELSE r.channels[1]
Unconditional(r) == r.roles = <<>> /\ r.attr = <<>>
AttrValues(p, key) == IF key \in DOMAIN p.attrs THEN p.attrs[key] ELSE {}

ViewerMatches(r, p) ==
    /\ r.roles = <<>> \/ r.roles[1] \cap p.roles /= {}
    /\ r.attr = <<>> \/ AttrValues(p, r.attr[1].key) \cap r.attr[1].allowed /= {}

\* Whether a rule applies to a principal. Channel first.
RuleMatches(r, p) ==
    CASE p.k = "user" -> "user" \in ChannelList(r) /\ ViewerMatches(r, p)
      [] p.k = "public_link" -> "public_link" \in ChannelList(r) /\ Unconditional(r)
      [] p.k = "server" -> "server" \in ChannelList(r) /\ Unconditional(r) /\ r.name = <<p.rule>>

ViewerValues(p, ref) ==
    CASE ref.k = "id" -> IF p.id = "" THEN {} ELSE {p.id}
      [] ref.k = "roles" -> p.roles
      [] ref.k = "attr" -> AttrValues(p, ref.key)

\* Whether a principal has every viewer value a filter needs. Only a user has a viewer.
HasValues(p, needs) ==
    IF p.k = "user" THEN \A ref \in needs : ViewerValues(p, ref) /= {} ELSE needs = {}

\* What rule i (counted from 0) allows this principal.
BindRule(i, r, p) ==
    CASE r.allow.k = "all" -> AllRows
      [] r.allow.k = "none" -> NoRows
      [] OTHER -> IF HasValues(p, r.allow.needs) THEN RuleFilter(i) ELSE NoRows

RECURSIVE BindFrom(_, _, _)
BindFrom(i, rules, p) ==
    IF i > Len(rules) THEN NoRows
    ELSE IF RuleMatches(rules[i], p) THEN BindRule(i - 1, rules[i], p)
    ELSE BindFrom(i + 1, rules, p)

\* The first rule that applies wins.
Bind(rules, p) == BindFrom(1, rules, p)

(***************************************************************************)
(* Theorems, checked on every rule Rs, policy P and principal Ps given.   *)
(***************************************************************************)
NoRulesNoRows(Ps) == \A p \in Ps : Bind(<<>>, p) = NoRows

NoMatchNoRows(P, Ps) ==
    \A rules \in P, p \in Ps :
        (\A i \in 1..Len(rules) : ~RuleMatches(rules[i], p)) => Bind(rules, p) = NoRows

\* FAIL CLOSED: every row is only ever the answer of a rule that applies and says so.
AllNeedsARule(P, Ps) ==
    \A rules \in P, p \in Ps :
        Bind(rules, p) = AllRows =>
            \E i \in 1..Len(rules) : RuleMatches(rules[i], p) /\ rules[i].allow.k = "all"

NoChannelIsUsersOnly(Rs, Ps) ==
    \A r \in Rs, p \in Ps : (r.channels = <<>> /\ p.k /= "user") => ~RuleMatches(r, p)

ServerRunsItsNamedRule(Rs, Ps) ==
    \A r \in Rs, p \in Ps : (p.k = "server" /\ RuleMatches(r, p)) => r.name = <<p.rule>>

RoleRuleNeedsAViewer(Rs, Ps) ==
    \A r \in Rs, p \in Ps : (r.roles /= <<>> /\ p.k /= "user") => ~RuleMatches(r, p)

MissingValueNoRows(Rs, Ps) ==
    \A r \in Rs, p \in Ps :
        (r.allow.k = "filter" /\ p.k = "user" /\ \E ref \in r.allow.needs : ViewerValues(p, ref) = {})
            => BindRule(0, r, p) = NoRows

ViewerFilterNoRowsWithoutViewer(Rs, Ps) ==
    \A r \in Rs, p \in Ps :
        (r.allow.k = "filter" /\ r.allow.needs /= {} /\ p.k /= "user") => BindRule(0, r, p) = NoRows
====
