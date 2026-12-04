import {
	dimensionValueType,
	isMark,
	type Model,
	parseMemberId,
	resolveDimension,
	shownAsMember,
	type ValuesResponse,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { type Execution, execute } from "../execute";
import { listing, rowCount } from "../listing";
import { calendarOf } from "../request";

const DEFAULT_LIMIT = 100;

/**
 * Keys as the field's own values: a number field's keys are numbers, a boolean's true or false,
 * so the filter compares like with like. A key that is no such value is left out.
 */
function typedKeys(model: Model, source: string, member: string, keys: readonly string[]) {
	const def = resolveDimension(model, source, member)?.dimension;
	const type = def === undefined ? "string" : dimensionValueType(def);
	if (type === "number")
		return keys.flatMap((k) => (k.trim() !== "" && Number.isFinite(Number(k)) ? [Number(k)] : []));
	if (type === "boolean")
		return keys.flatMap((k) => (k === "true" ? [true] : k === "false" ? [false] : []));
	return [...keys];
}

/**
 * A query listing a member's distinct values in code-point order (by name, for one shown as
 * another), narrowed by a search. Its groups are counted by the library's own row count, so it
 * reads the field, the names it is shown as, and nothing else of the host's.
 */
function valuesQuery(
	x: Pick<Execution, "rt">,
	a: { member: string; search?: string; keys?: readonly string[] },
	limit: number,
): WireQuery {
	const { model } = x.rt.options;
	const { member, search } = a;
	const source = parseMemberId(member)?.source ?? "";
	// A member shown as another is listed with its names, in their order, and searched by them.
	const shown = shownAsMember(model, source, member);
	const filters = [
		...(search === undefined || search === ""
			? []
			: [{ member: shown ?? member, op: "contains" as const, values: [search] }]),
		...(a.keys === undefined
			? []
			: [{ member, op: "in" as const, values: typedKeys(model, source, member, a.keys) }]),
	];
	return {
		kind: "aggregate",
		source,
		measures: [{ id: "m1", measure: rowCount(source) }],
		dimensions: [
			{ id: "d1", member },
			...(shown === undefined ? [] : [{ id: "d2" as const, member: shown }]),
		],
		...(filters.length === 0 ? {} : { filters: { all: filters } }),
		order: [
			...(shown === undefined ? [] : [{ by: "d2" as const, dir: "asc" as const }]),
			{ by: "d1" as const, dir: "asc" as const },
		],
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
		...listing(x),
		query,
		calendar: calendarOf(x.rt.options, undefined, x.request),
	});
	// The values query has no Other or total, so no row is marked. A value with two names is a row
	// each: the page is the first `limit` rows, each value once, and there is more past it when a
	// row was left out, or when the source answered a cut list (a query provider's `truncated`).
	const rows = answer.rows.flatMap((row) => {
		const cell = row[0] ?? null;
		if (cell === null || typeof cell !== "object") return [cell];
		return isMark(cell) ? [] : [cell.v];
	});
	const page = [...new Set(rows.slice(0, limit))];
	// `execute` labels a labelled member's column, so the labels come with it.
	const labels = answer.columns[0]?.labels;
	return {
		values: page,
		// More follow the page, or the source said its own list was cut before the search.
		more: rows.length > limit || answer.status === "truncated",
		...(labels === undefined ? {} : { labels: labelsOf(page, labels) }),
	};
}

/**
 * The labels of a page's own values. The query reads one row past the page, to say whether more
 * follow, and that row's value is labelled with the rest: its label is not the page's to give.
 */
function labelsOf(
	page: readonly unknown[],
	labels: Readonly<Record<string, string>>,
): Record<string, string> {
	// Labels are keyed by a value's text, so a page of numeric ids is matched by text too.
	const own = new Set(page.map(String));
	return Object.fromEntries(Object.entries(labels).filter(([value]) => own.has(value)));
}
