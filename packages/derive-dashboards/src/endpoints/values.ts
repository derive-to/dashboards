import {
	isMark,
	parseMemberId,
	type ValuesResponse,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { type Execution, execute } from "../execute";
import { labelMember, listingMeasure } from "../labels";
import { calendarOf } from "../request";

const DEFAULT_LIMIT = 100;

/** A query listing a member's distinct values in code-point order, narrowed by a search. */
function valuesQuery(
	x: Pick<Execution, "rt">,
	a: { member: string; search?: string; keys?: readonly string[] },
	limit: number,
): WireQuery {
	const { model } = x.rt.options;
	const { member, search } = a;
	const source = parseMemberId(member)?.source ?? "";
	// A labelled member is searched by what it shows (a name), not by its value (an id).
	const shown = labelMember(model, source, member) ?? member;
	const filters = [
		...(search === undefined || search === ""
			? []
			: [{ member: shown, op: "contains" as const, values: [search] }]),
		...(a.keys === undefined ? [] : [{ member, op: "in" as const, values: [...a.keys] }]),
	];
	return {
		kind: "aggregate",
		source,
		measures: [{ id: "m1", measure: listingMeasure(model, member) }],
		dimensions: [{ id: "d1", member }],
		...(filters.length === 0 ? {} : { filters: { all: filters } }),
		order: [{ by: "d1", dir: "asc" }],
		limit: limit + 1,
	};
}

/**
 * A page of a member's distinct values that this viewer can see: run through the planner under
 * their tenant, policy and any lock, so a value never comes from a row they cannot read.
 */
export async function memberValues(
	x: Omit<Execution, "query" | "calendar">,
	a: { member: string; search?: string; keys?: readonly string[]; limit?: number },
): Promise<ValuesResponse> {
	const limit = a.limit ?? DEFAULT_LIMIT;
	const query = valuesQuery(x, a, limit);
	const answer = await execute({
		...x,
		query,
		calendar: calendarOf(x.rt.options),
	});
	// The values query has no Other or total, so no row is marked.
	const values = answer.rows.flatMap((row) => {
		const cell = row[0] ?? null;
		if (cell === null || typeof cell !== "object") return [cell];
		return isMark(cell) ? [] : [cell.v];
	});
	const page = values.slice(0, limit);
	// `execute` labels a labelled member's column, so the page's labels come with it.
	const labels = answer.columns[0]?.labels;
	return {
		values: page,
		more: values.length > limit,
		...(labels === undefined ? {} : { labels }),
	};
}
