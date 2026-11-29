---- MODULE Values ----
(***************************************************************************)
(* One filter leaf: values and the 14 operators. It mirrors                *)
(* packages/core/src/oracle/logic.ts, built from the same few primitives.  *)
(* Text is a sequence of code points, so it orders by code point.          *)
(***************************************************************************)
EXTENDS Integers, Sequences

Null == [t |-> "null", i |-> 0, s |-> <<>>, b |-> FALSE]
Int(n) == [t |-> "int", i |-> n, s |-> <<>>, b |-> FALSE]
Text(cs) == [t |-> "text", i |-> 0, s |-> cs, b |-> FALSE]
Bool(x) == [t |-> "bool", i |-> 0, s |-> <<>>, b |-> x]

IsNull(v) == v.t = "null"

\* Equal: only two non-null values of one type.
EqV(a, b) == a.t = b.t /\ ~IsNull(a) /\ a = b

RECURSIVE SeqLt(_, _)
SeqLt(a, b) == IF b = <<>> THEN FALSE
               ELSE IF a = <<>> THEN TRUE
               ELSE IF Head(a) = Head(b) THEN SeqLt(Tail(a), Tail(b))
               ELSE Head(a) < Head(b)

\* Less than: numbers by value, text by code point, false before true.
LtV(a, b) == /\ a.t = b.t
             /\ CASE a.t = "int" -> a.i < b.i
                  [] a.t = "text" -> SeqLt(a.s, b.s)
                  [] a.t = "bool" -> ~a.b /\ b.b
                  [] OTHER -> FALSE

IsPrefix(p, t) == Len(p) <= Len(t) /\ SubSeq(t, 1, Len(p)) = p
IsInfix(p, t) == \E k \in 0..(Len(t) - Len(p)) : SubSeq(t, k + 1, k + Len(p)) = p

ContainsV(a, b) == a.t = "text" /\ b.t = "text" /\ IsInfix(b.s, a.s)
StartsWithV(a, b) == a.t = "text" /\ b.t = "text" /\ IsPrefix(b.s, a.s)

PositiveOps == {"equals", "in", "contains", "startsWith", "gt", "gte", "lt", "lte", "between"}
NegationOf == [notEquals |-> "equals", notIn |-> "in", notContains |-> "contains"]
NegativeOps == DOMAIN NegationOf
Ops == PositiveOps \cup NegativeOps \cup {"set", "notSet"}

\* A test of the first operand. A missing operand is no match.
First(xs, Test(_)) == xs /= <<>> /\ Test(xs[1])
Take1(xs) == IF xs = <<>> THEN <<>> ELSE <<xs[1]>>
Drop1(xs) == IF xs = <<>> THEN <<>> ELSE Tail(xs)

Gte(v, xs) == First(xs, LAMBDA x : LtV(x, v) \/ EqV(v, x))
Lte(v, xs) == First(xs, LAMBDA x : LtV(v, x) \/ EqV(v, x))

Positive(op, v, xs) ==
    CASE op = "equals" -> First(xs, LAMBDA x : EqV(v, x))
      [] op = "in" -> \E k \in 1..Len(xs) : EqV(v, xs[k])
      [] op = "contains" -> First(xs, LAMBDA x : ContainsV(v, x))
      [] op = "startsWith" -> First(xs, LAMBDA x : StartsWithV(v, x))
      [] op = "gt" -> First(xs, LAMBDA x : LtV(x, v))
      [] op = "gte" -> Gte(v, xs)
      [] op = "lt" -> First(xs, LAMBDA x : LtV(v, x))
      [] op = "lte" -> Lte(v, xs)
      [] op = "between" -> Gte(v, Take1(xs)) /\ Lte(v, Take1(Drop1(xs)))

\* The meaning of one leaf: always true or false, never unknown.
Leaf(op, v, xs) ==
    CASE op = "set" -> ~IsNull(v)
      [] op = "notSet" -> IsNull(v)
      [] op \in NegativeOps -> ~(~IsNull(v) /\ Positive(NegationOf[op], v, xs))
      [] OTHER -> ~IsNull(v) /\ Positive(op, v, xs)

(***************************************************************************)
(* Theorems, checked on every value V and operand list L the caller gives. *)
(***************************************************************************)
Pairs(V) == {<<x, y>> : x \in V, y \in V}

NullMatchesNoPositive(L) == \A op \in PositiveOps, xs \in L : ~Leaf(op, Null, xs)
NullMatchesEveryNegative(L) == \A op \in NegativeOps, xs \in L : Leaf(op, Null, xs)
NullOperandMatchesNoPositive(V) ==
    /\ \A op \in PositiveOps, v \in V : ~Leaf(op, v, <<Null>>)
    /\ \A v, x \in V : ~Leaf("between", v, <<Null, x>>) /\ ~Leaf("between", v, <<x, Null>>)
SetIsNotNotSet(V) == \A v \in V : Leaf("set", v, <<>>) = ~Leaf("notSet", v, <<>>)
NegativeIsNotPositive(V, L) ==
    \A op \in NegativeOps, v \in V, xs \in L : Leaf(op, v, xs) = ~Leaf(NegationOf[op], v, xs)
InIsAnyEquals(V) ==
    /\ \A v, x, y \in V : Leaf("in", v, <<x, y>>) = (Leaf("equals", v, <<x>>) \/ Leaf("equals", v, <<y>>))
    /\ \A v \in V : ~Leaf("in", v, <<>>)
Trichotomy(V) ==
    \A v, x \in V : (v.t = x.t /\ ~IsNull(v) /\ ~IsNull(x)) =>
        LET lt == Leaf("lt", v, <<x>>)
            eq == Leaf("equals", v, <<x>>)
            gt == Leaf("gt", v, <<x>>)
        IN (lt \/ eq \/ gt) /\ ~(lt /\ eq) /\ ~(lt /\ gt) /\ ~(eq /\ gt)
GteIsGtOrEquals(V) ==
    \A v, x \in V : /\ Leaf("gte", v, <<x>>) = (Leaf("gt", v, <<x>>) \/ Leaf("equals", v, <<x>>))
                    /\ Leaf("lte", v, <<x>>) = (Leaf("lt", v, <<x>>) \/ Leaf("equals", v, <<x>>))
LtIsTransitive(V) ==
    \A v, x, y \in V : (Leaf("lt", v, <<x>>) /\ Leaf("lt", x, <<y>>)) => Leaf("lt", v, <<y>>)
BetweenIsBothEnds(V) ==
    \A v, x, y \in V :
        /\ Leaf("between", v, <<x, y>>) = (Leaf("gte", v, <<x>>) /\ Leaf("lte", v, <<y>>))
        /\ Leaf("gt", x, <<y>>) => ~Leaf("between", v, <<x, y>>)
        /\ Leaf("between", v, <<x, x>>) = Leaf("equals", v, <<x>>)
DifferentTypesNeverCompare(V) ==
    \A op \in PositiveOps, v, x \in V : v.t /= x.t => ~Leaf(op, v, <<x>>)

LeafTheorems(V, L) ==
    /\ NullMatchesNoPositive(L)
    /\ NullMatchesEveryNegative(L)
    /\ NullOperandMatchesNoPositive(V)
    /\ SetIsNotNotSet(V)
    /\ NegativeIsNotPositive(V, L)
    /\ InIsAnyEquals(V)
    /\ Trichotomy(V)
    /\ GteIsGtOrEquals(V)
    /\ LtIsTransitive(V)
    /\ BetweenIsBothEnds(V)
    /\ DifferentTypesNeverCompare(V)
====
