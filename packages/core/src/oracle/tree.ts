import type { BoundFilter } from "../query/filter";
import type { JoinName, Primitive } from "../types/primitives";
import { type Collation, evaluateLeaf } from "./filter";

/** How the oracle reads one row while it evaluates a filter. */
export type RowReader<Row> = {
	/** The value of a member on this row; undefined and null both mean "no value". */
	value(row: Row, member: string): Primitive | undefined;
	/** The collation of a member. Defaults to binary. */
	collation?(member: string): Collation;
	/** The child rows reached from this row through a one-to-many join. */
	children(row: Row, join: JoinName): readonly Row[];
};

export class UnboundFilterError extends Error {
	constructor(member: string) {
		super(`The filter on "${member}" still holds a viewer value or a variable. Resolve it first.`);
		this.name = "UnboundFilterError";
	}
}

/**
 * Evaluates a bound filter on one row. Every node is true or false, never unknown.
 *
 * - `all` of nothing is true; `any` of nothing is false.
 * - `some` is true when at least one child row matches. `none` is true when no child row
 *   matches, which includes a row with no children.
 */
export function evaluateFilter<Row>(
	filter: BoundFilter,
	row: Row,
	reader: RowReader<Row>,
): boolean {
	if ("all" in filter) return filter.all.every((node) => evaluateFilter(node, row, reader));
	if ("any" in filter) return filter.any.some((node) => evaluateFilter(node, row, reader));
	if ("not" in filter) return !evaluateFilter(filter.not, row, reader);
	if ("some" in filter) {
		const { join, where } = filter.some;
		return reader.children(row, join).some((child) => evaluateFilter(where, child, reader));
	}
	if ("none" in filter) {
		const { join, where } = filter.none;
		return !reader.children(row, join).some((child) => evaluateFilter(where, child, reader));
	}
	if (!("values" in filter)) throw new UnboundFilterError(filter.member);
	return evaluateLeaf(
		reader.value(row, filter.member),
		filter.op,
		filter.values,
		reader.collation?.(filter.member) ?? "binary",
	);
}
