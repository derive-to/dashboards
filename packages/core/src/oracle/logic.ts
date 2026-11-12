import { NEGATION_OF, type Op, type PositiveOp } from "../query/filter";

/**
 * The few primitives every filter operator is built from. `B` is a truth value and `V` is a
 * cell value. The same operator definitions below run on plain JavaScript values (the
 * oracle) and on symbolic values (the SMT proofs), so what is proven is what runs.
 *
 * An instance must make `eq` and `lt` false whenever either side is null or the two sides
 * have different types.
 */
export interface Logic<B, V> {
	readonly yes: B;
	readonly no: B;
	and(a: B, b: B): B;
	or(a: B, b: B): B;
	not(a: B): B;
	isNull(v: V): B;
	eq(a: V, b: V): B;
	lt(a: V, b: V): B;
	contains(text: V, part: V): B;
	startsWith(text: V, part: V): B;
}

type Operator = <B, V>(L: Logic<B, V>, v: V, xs: readonly V[]) => B;

/** Applies a test to the operand at `index`. A missing operand is no match. */
function withOperand<B, V>(L: Logic<B, V>, xs: readonly V[], index: number, test: (x: V) => B): B {
	const x = xs[index];
	return x === undefined ? L.no : test(x);
}

const gte: Operator = (L, v, xs) => withOperand(L, xs, 0, (x) => L.or(L.lt(x, v), L.eq(v, x)));
const lte: Operator = (L, v, xs) => withOperand(L, xs, 0, (x) => L.or(L.lt(v, x), L.eq(v, x)));

/** Every positive operator, defined once. */
export const POSITIVE: { readonly [K in PositiveOp]: Operator } = {
	equals: (L, v, xs) => withOperand(L, xs, 0, (x) => L.eq(v, x)),
	in: (L, v, xs) => xs.reduce((found, x) => L.or(found, L.eq(v, x)), L.no),
	contains: (L, v, xs) => withOperand(L, xs, 0, (x) => L.contains(v, x)),
	startsWith: (L, v, xs) => withOperand(L, xs, 0, (x) => L.startsWith(v, x)),
	gt: (L, v, xs) => withOperand(L, xs, 0, (x) => L.lt(x, v)),
	gte,
	lt: (L, v, xs) => withOperand(L, xs, 0, (x) => L.lt(v, x)),
	lte,
	between: (L, v, xs) => L.and(gte(L, v, xs.slice(0, 1)), lte(L, v, xs.slice(1, 2))),
};

function isPositive(op: Op): op is PositiveOp {
	return op in POSITIVE;
}

/**
 * The meaning of one filter leaf.
 *
 * - `set` and `notSet` are the only tests that look at null.
 * - A positive operator on null is no match.
 * - A negative operator is exactly NOT of its positive, so on null it matches.
 */
export function leaf<B, V>(L: Logic<B, V>, op: Op, v: V, xs: readonly V[]): B {
	if (op === "set") return L.not(L.isNull(v));
	if (op === "notSet") return L.isNull(v);
	if (isPositive(op)) return L.and(L.not(L.isNull(v)), POSITIVE[op](L, v, xs));
	return L.not(leaf(L, NEGATION_OF[op], v, xs));
}
