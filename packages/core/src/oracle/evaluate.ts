import { answersWhole, withoutGrain } from "../query/fold";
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

/**
 * With `time.whole`: the answer of the query without its grain (`withoutGrain`), its rows in
 * the layout `[...dimensions, ...measures, ...calcs]`, Other and totals one row each.
 */
export type OracleWhole = {
	rows: Cell[][];
	other?: Cell[][];
	totals?: Cell[][];
	segmentOther?: Cell[][];
};

/** Rows are `[bucket?, ...dimensions, ...measures, ...calcs]`; Other and totals have one row per bucket. */
export type OracleResult = {
	columns: string[];
	rows: Cell[][];
	other?: Cell[][];
	totals?: Cell[][];
	/** With a dimension's `other`: the values its limit left out. */
	segmentOther?: Cell[][];
	/** With `time.whole`: the answer of the query without its grain. */
	whole?: OracleWhole;
	/** The comparison period, restricted to the groups the main result has. */
	compare?: {
		rows: Cell[][];
		totals?: Cell[][];
		segmentOther?: Cell[][];
		range: { from: string; to: string };
		/** With `time.whole`: the comparison's whole, restricted to the groups the main whole has. */
		whole?: Omit<OracleWhole, "other">;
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
 * (the uncut query, for a query whose dimensions have cuts). With `time.whole`, the answer also
 * holds the query without its grain, read from the same rows, and so does its comparison: the
 * comparison query without its grain, so it reads the span the comparison's rows read.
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
	const reads = { own: readOf(input), whole: wholeInput && readOf(wholeInput) };
	const main = withWhole(answer(input, reads.own, reads.whole), foldOf(input, reads));
	const second = comparisonQuery(input);
	if (second === undefined) return main;
	const before = {
		own: { rows: factRows({ ...input, query: second.query }) },
		whole: wholeInput && secondOf(wholeInput),
	};
	const previous = answer({ ...input, query: second.query }, before.own, before.whole);
	const folded = foldOf({ ...input, query: second.query }, before, answersWhole(input.query));
	return withCompare(input, main, withWhole(previous, folded), second.range);
}

type Reads = { own: Read; whole: Read | undefined };

/**
 * The answer of the query without its grain over the same rows, when the query asks for its
 * whole (`asked`, by default its own `time.whole`). A comparison query has no `time.whole` of
 * its own: the query it compares for asks.
 */
function foldOf(
	input: OracleInput,
	reads: Reads,
	asked = answersWhole(input.query),
): OracleWhole | undefined {
	if (!asked) return undefined;
	const { columns: _columns, ...fold } = answer(
		{ ...input, query: withoutGrain(input.query) },
		reads.own,
		reads.whole,
	);
	return fold;
}

const withWhole = (result: OracleResult, whole: OracleWhole | undefined): OracleResult =>
	whole === undefined ? result : { ...result, whole };

/** A comparison's rows cut to the groups `keys` holds, by their dimension cells after `offset`. */
function cutTo(rows: Cell[][], keys: ReadonlySet<string>, offset: number, width: number) {
	return rows.filter((row) => keys.has(canonical(row.slice(offset, offset + width))));
}

/** The groups of an answer's rows, by their dimension cells after `offset`. */
const groupKeys = (rows: readonly Cell[][], offset: number, width: number) =>
	new Set(rows.map((row) => canonical(row.slice(offset, offset + width))));

/**
 * The comparison period's answer beside the main one, cut to the groups the main one has, and
 * its whole cut to the groups the main whole has.
 */
function withCompare(
	input: OracleInput,
	main: OracleResult,
	previous: OracleResult,
	range: { from: string; to: string },
): OracleResult {
	const offset = input.query.time?.grain === undefined ? 0 : 1;
	const width = (input.query.dimensions ?? []).length;
	const kept = groupKeys(main.rows, offset, width);
	const whole =
		previous.whole === undefined || main.whole === undefined
			? {}
			: {
					whole: {
						rows: cutTo(previous.whole.rows, groupKeys(main.whole.rows, 0, width), 0, width),
						...(previous.whole.totals === undefined ? {} : { totals: previous.whole.totals }),
					},
				};
	return {
		...main,
		compare: {
			rows: cutTo(previous.rows, kept, offset, width),
			...(previous.totals === undefined ? {} : { totals: previous.totals }),
			range,
			...whole,
		},
	};
}
