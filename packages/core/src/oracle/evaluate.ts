import type { Cell } from "../query/types";
import { readsPrevious } from "../result/calc";
import { comparator, type Key } from "../result/order";
import { canonical } from "../value/canonical";
import type { OracleInput, SourceRow, Unread } from "./data";
import { factRows, unreadable } from "./facts";
import { groupLabels } from "./groups";
import { levels } from "./levels";
import { groupsOf, passOf, perBucket, type Read, rankValues } from "./split";
import { comparisonQuery } from "./time-axis";

/** Rows are `[bucket?, ...dimensions, ...measures, ...calcs]`; Other and totals have one row per bucket. */
export type OracleResult = {
	columns: string[];
	rows: Cell[][];
	other?: Cell[][];
	totals?: Cell[][];
	/** With a dimension's `other`: the values its limit left out. */
	segmentOther?: Cell[][];
	/** The comparison period, restricted to the groups the main result has. */
	compare?: {
		rows: Cell[][];
		totals?: Cell[][];
		segmentOther?: Cell[][];
		range: { from: string; to: string };
	};
	/** Set when the principal can read no row of the fact source: no rows, not zeros. */
	unreadable?: true;
	/** Stored values left out because they do not read as their column's storage, by column. */
	unread?: readonly Unread[];
};

function columnsOf(input: OracleInput, grain: boolean): string[] {
	const { query } = input;
	return [
		...(grain ? ["t"] : []),
		...(query.dimensions ?? []).map((d) => d.id),
		...query.measures.map((m) => m.id),
		...(query.calc ?? []).map((c) => c.id),
	];
}

function answer(input: OracleInput, own: Read, whole?: Read): OracleResult {
	const { query } = input;
	const pass = passOf(input, own, whole);
	const { dimsKey } = pass;
	const values = rankValues(pass);
	const grain = query.time?.grain !== undefined;
	const limit = query.limit === undefined ? {} : { limit: query.limit };
	const ranked = levels(pass.rows, dimsKey, values, { ...limit, rankBy: comparator(query, 0) });
	const kept = new Set(ranked.rows.map((g) => canonical(g.key)));
	const isKept = (row: SourceRow) => kept.has(canonical(dimsKey(row)));
	const groups = groupsOf(pass, ranked.rows, isKept, values);
	const rest = pass.rows.filter((row) => !isKept(row));
	const labels = groupLabels(input, pass.rows, dimsKey);
	const relabel = (key: Key): Key => {
		const dims = grain ? key.slice(1) : key;
		const shown = labels.get(canonical(dims)) ?? dims;
		return grain ? [key[0] ?? null, ...shown] : shown;
	};
	return {
		columns: columnsOf(input, grain),
		rows: groups.map((g) => [...relabel(g.key), ...g.value]),
		...(query.other === true && rest.length > 0 ? { other: perBucket(pass, rest, false) } : {}),
		...(query.total === true ? { totals: perBucket(pass, pass.whole.rows, true) } : {}),
	};
}

/**
 * The reference answer to a query over plain rows. Every engine must give the same answer.
 * It applies tenant, row policy, locks and required filters as data, so a planner bug
 * shows up as a wrong answer.
 *
 * With a limit, groups are ranked over the whole range first; with a time grain the kept
 * groups are then split by bucket. Other and totals are computed from rows, per bucket. A
 * comparison reads the comparison span with the same query and keeps only the groups the
 * main result has.
 */
/** A query's fact rows, and its comparison period's when a formula reads them. */
function readOf(input: OracleInput): Read {
	const second = comparisonQuery(input);
	if (second === undefined || !readsPrevious(input.query)) return { rows: factRows(input) };
	return { rows: factRows(input), previous: factRows({ ...input, query: second.query }) };
}

/** The comparison period's fact rows of a query, with no comparison of their own. */
function secondOf(input: OracleInput): Read | undefined {
	const second = comparisonQuery(input);
	return second === undefined ? undefined : { rows: factRows({ ...input, query: second.query }) };
}

/**
 * `whole`: the query whose rows the totals and `total` refs read, when not `input.query`
 * (the uncut query, for a query whose dimensions have cuts).
 */
export function evaluatePlain(input: OracleInput, whole?: OracleInput["query"]): OracleResult {
	if (unreadable(input)) {
		return {
			columns: columnsOf(input, input.query.time?.grain !== undefined),
			rows: [],
			unreadable: true,
		};
	}
	const wholeInput = whole === undefined ? undefined : { ...input, query: whole };
	const main = answer(input, readOf(input), wholeInput && readOf(wholeInput));
	const second = comparisonQuery(input);
	if (second === undefined) return main;
	const previous = answer(
		{ ...input, query: second.query },
		{ rows: factRows({ ...input, query: second.query }) },
		wholeInput && secondOf(wholeInput),
	);
	return withCompare(input, main, previous, second.range);
}

/** The comparison period's answer beside the main one, cut to the groups the main one has. */
function withCompare(
	input: OracleInput,
	main: OracleResult,
	previous: OracleResult,
	range: { from: string; to: string },
): OracleResult {
	const offset = input.query.time?.grain === undefined ? 0 : 1;
	const width = (input.query.dimensions ?? []).length;
	const dimsOf = (row: readonly Cell[]) => canonical(row.slice(offset, offset + width));
	const keys = new Set(main.rows.map((row) => dimsOf(row)));
	return {
		...main,
		compare: {
			rows: previous.rows.filter((row) => keys.has(dimsOf(row))),
			...(previous.totals === undefined ? {} : { totals: previous.totals }),
			range,
		},
	};
}
