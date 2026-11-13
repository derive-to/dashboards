import { isMark, type Primitive, parseMemberId, type WireQuery } from "@derive-to/dashboards-core";
import { type Execution, execute } from "../execute";
import { HttpError } from "../http";
import { calendarOf } from "../request";

const DEFAULT_LIMIT = 100;

/** A query listing a member's distinct values in code-point order, narrowed by a search. */
function valuesQuery(
	x: Pick<Execution, "rt">,
	member: string,
	search: string | undefined,
	limit: number,
): WireQuery {
	const ref = parseMemberId(member);
	const source = ref === undefined ? undefined : x.rt.options.model.sources[ref.source];
	// Any measure groups the values; a plain count is the cheapest to compute alongside.
	const measures = source === undefined ? [] : Object.entries(source.measures);
	const measure = (measures.find(([, m]) => m.kind === "count" && !("distinct" in m)) ??
		measures[0])?.[0];
	if (ref === undefined || measure === undefined)
		throw new HttpError(
			400,
			"QUERY_INVALID",
			`"${member}" is not a member whose values can be listed.`,
		);
	return {
		kind: "aggregate",
		source: ref.source,
		measures: [{ id: "m1", measure: `${ref.source}.${measure}` }],
		dimensions: [{ id: "d1", member }],
		...(search === undefined || search === ""
			? {}
			: { filters: { member, op: "contains", values: [search] } }),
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
	a: { member: string; search?: string; limit?: number },
): Promise<{ values: Primitive[]; more: boolean }> {
	const limit = a.limit ?? DEFAULT_LIMIT;
	const query = valuesQuery(x, a.member, a.search, limit);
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
	return { values: values.slice(0, limit), more: values.length > limit };
}
