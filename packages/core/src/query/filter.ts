import type { JoinName, Primitive } from "../types/primitives";

export const POSITIVE_OPS = [
	"equals",
	"in",
	"contains",
	"startsWith",
	"gt",
	"gte",
	"lt",
	"lte",
	"between",
] as const;
export const NEGATIVE_OPS = ["notEquals", "notIn", "notContains"] as const;
/** The only tests that look at null. */
export const NULL_OPS = ["set", "notSet"] as const;

export type PositiveOp = (typeof POSITIVE_OPS)[number];
export type NegativeOp = (typeof NEGATIVE_OPS)[number];
export type NullOp = (typeof NULL_OPS)[number];
export type Op = PositiveOp | NegativeOp | NullOp;

/** Each negative operator is exactly NOT of one positive operator. */
export const NEGATION_OF: Record<NegativeOp, PositiveOp> = {
	notEquals: "equals",
	notIn: "in",
	notContains: "contains",
};

/** A value taken from the viewer at request time. Legal only on the "user" channel. */
export type ViewerRef = "id" | "roles" | `attributes.${string}`;

/** Whether a value read from outside the types (JSON, JavaScript) is an operator. */
export function isOp(op: unknown): op is Op {
	return [POSITIVE_OPS, NEGATIVE_OPS, NULL_OPS].some((ops) => ops.some((known) => known === op));
}

/** Whether a value read from outside the types is a viewer value a rule may use. */
export function isViewerRef(ref: unknown): ref is ViewerRef {
	return (
		ref === "id" ||
		ref === "roles" ||
		(typeof ref === "string" && ref.startsWith("attributes.") && ref.length > "attributes.".length)
	);
}

export type ValueLeaf<Member extends string = string> = {
	member: Member;
	op: Op;
	values: readonly Primitive[];
	/**
	 * Set only by the engine, on a limited dimension's kept values: a test that keeps most rows,
	 * which no index would answer, so its SQL leaves out the tests that are there for an index.
	 * The wire schema refuses it, and it changes no answer.
	 */
	broad?: true;
};
export type ViewerLeaf<Member extends string = string> = {
	member: Member;
	op: Op;
	viewer: ViewerRef;
};
export type VariableLeaf<Member extends string = string> = {
	member: Member;
	op: Op;
	variable: string;
};
export type Leaf<Member extends string = string> =
	| ValueLeaf<Member>
	| ViewerLeaf<Member>
	| VariableLeaf<Member>;

/**
 * One tree shape for every filter, with no ids. This is the form that runs: model filters,
 * locks, deltas, receipts and every query. `some` and `none` speak about one child row
 * reached through a named one-to-many join.
 */
export type WireFilter =
	| { all: readonly WireFilter[] }
	| { any: readonly WireFilter[] }
	| { not: WireFilter }
	| Leaf
	| { some: { join: JoinName; where: WireFilter } }
	| { none: { join: JoinName; where: WireFilter } };

export type NodeId = string;
/** Ids on every node. Used only inside documents, so commands and merge can address a node. */
export type StoredFilter = { id: NodeId } & (
	| { all: readonly StoredFilter[] }
	| { any: readonly StoredFilter[] }
	| { not: StoredFilter }
	| Leaf
	| { some: { join: JoinName; where: StoredFilter } }
	| { none: { join: JoinName; where: StoredFilter } }
);

/**
 * A filter after resolve: every leaf holds plain values. A viewer reference or a variable
 * cannot appear anywhere in it, by type. The only way to get one from a wire filter is
 * `isBound`, so nothing downstream needs a runtime check or an error path for it.
 */
export type BoundFilter =
	| { all: readonly BoundFilter[] }
	| { any: readonly BoundFilter[] }
	| { not: BoundFilter }
	| ValueLeaf
	| { some: { join: JoinName; where: BoundFilter } }
	| { none: { join: JoinName; where: BoundFilter } };

export function isLeaf(node: WireFilter): node is Leaf {
	return "member" in node;
}

/** Proves that no viewer reference and no variable is left anywhere in the tree. */
export function isBound(filter: WireFilter): filter is BoundFilter {
	if ("all" in filter) return filter.all.every(isBound);
	if ("any" in filter) return filter.any.every(isBound);
	if ("not" in filter) return isBound(filter.not);
	if ("some" in filter) return isBound(filter.some.where);
	if ("none" in filter) return isBound(filter.none.where);
	return "values" in filter;
}

/** Drops every node id, giving the form that runs. */
export function stripIds(filter: StoredFilter): WireFilter {
	if ("all" in filter) return { all: filter.all.map(stripIds) };
	if ("any" in filter) return { any: filter.any.map(stripIds) };
	if ("not" in filter) return { not: stripIds(filter.not) };
	if ("some" in filter) {
		return { some: { join: filter.some.join, where: stripIds(filter.some.where) } };
	}
	if ("none" in filter) {
		return { none: { join: filter.none.join, where: stripIds(filter.none.where) } };
	}
	if ("values" in filter) return { member: filter.member, op: filter.op, values: filter.values };
	if ("viewer" in filter) return { member: filter.member, op: filter.op, viewer: filter.viewer };
	return { member: filter.member, op: filter.op, variable: filter.variable };
}
