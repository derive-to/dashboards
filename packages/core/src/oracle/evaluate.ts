import type { Cell } from "../query/types";
import { readsPrevious } from "../result/calc";
import { comparator, type Key } from "../result/order";
import { canonical } from "../value/canonical";
import type { OracleInput, SourceRow } from "./data";
import { factRows, unreadable } from "./facts";
import { groupLabels } from "./groups";
import { levels } from "./levels";
import { groupsOf, passOf, perBucket, rankValues } from "./split";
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
	compare?: { rows: Cell[][]; totals?: Cell[][]; range: { from: string; to: string } };
	/** Set when the principal can read no row of the fact source: no rows, not zeros. */
	unreadable?: true;
};

function columnsOf(input: OracleInput, grain: boolean): string[] {
	const { query } = input;
	return [
		...(grain ? ["t"] : []),
		...(query.dimensions ?? []).map((d) => d.as),
		...query.measures.map((m) => m.as),
		...(query.calc ?? []).map((c) => c.as),
	];
}

function answer(input: OracleInput, previous?: SourceRow[]): OracleResult {
	const { query } = input;
	const pass = passOf(input, previous);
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
		...(query.total === true ? { totals: perBucket(pass, pass.rows, true) } : {}),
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
export function evaluatePlain(input: OracleInput): OracleResult {
	if (unreadable(input)) {
		return {
			columns: columnsOf(input, input.query.time?.grain !== undefined),
			rows: [],
			unreadable: true,
		};
	}
	const second = comparisonQuery(input);
	const main = answer(
		input,
		second !== undefined && readsPrevious(input.query)
			? factRows({ ...input, query: second.query })
			: undefined,
	);
	if (second === undefined) return main;
	const previous = answer({ ...input, query: second.query });
	const offset = input.query.time?.grain === undefined ? 0 : 1;
	const width = (input.query.dimensions ?? []).length;
	const dimsOf = (row: readonly Cell[]) => canonical(row.slice(offset, offset + width));
	const keys = new Set(main.rows.map((row) => dimsOf(row)));
	return {
		...main,
		compare: {
			rows: previous.rows.filter((row) => keys.has(dimsOf(row))),
			...(previous.totals === undefined ? {} : { totals: previous.totals }),
			range: second.range,
		},
	};
}
