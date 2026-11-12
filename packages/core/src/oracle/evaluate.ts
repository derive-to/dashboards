import type { Cell } from "../query/types";
import { comparator, compareKeys, type Group, type Key } from "../result/order";
import { canonical } from "../value/canonical";
import { type OracleInput, type SourceRow, sourceOf } from "./data";
import { factRows, unreadable } from "./facts";
import { groupLabels, groupValue } from "./groups";
import { levels } from "./levels";
import { comparisonQuery, fillBuckets } from "./time-axis";
import { bucketOf } from "./time-value";
import { type ValueCtx, valueCells } from "./values";

/** Rows are `[bucket?, ...dimensions, ...measures, ...calcs]`; Other and totals have one row per bucket. */
export type OracleResult = {
	columns: string[];
	rows: Cell[][];
	other?: Cell[][];
	totals?: Cell[][];
	/** The comparison period, restricted to the groups the main result has. */
	compare?: { rows: Cell[][]; totals?: Cell[][]; range: { from: string; to: string } };
	/** Set when the principal can read no row of the fact source: no rows, not zeros. */
	unreadable?: true;
};

function perBucket(ctx: ValueCtx, rows: readonly SourceRow[], grain: boolean): Cell[][] {
	const groups = levels(
		rows,
		(row) => [bucketOf(ctx.input, row)],
		(rs) => valueCells(ctx, rs),
	);
	return groups.rows.map((g) => [...(grain ? g.key : []), ...g.value]);
}

function columnsOf(input: OracleInput, grain: boolean): string[] {
	const { query } = input;
	return [
		...(grain ? ["t"] : []),
		...(query.dimensions ?? []).map((d) => d.as),
		...query.measures.map((m) => m.as),
		...(query.calc ?? []).map((c) => c.as),
	];
}

type Pass = {
	input: OracleInput;
	ctx: ValueCtx;
	rows: SourceRow[];
	dimsKey: (row: SourceRow) => Key;
};

/** The kept groups split by bucket, in bucket order then rank, with empty buckets filled. */
function timeGroups(pass: Pass, keptRows: readonly SourceRow[], ranked: readonly Group<Cell[]>[]) {
	const { input, ctx, dimsKey } = pass;
	const byTime = comparator(input.query, 1);
	const split = levels(
		keptRows,
		(row) => [bucketOf(input, row), ...dimsKey(row)],
		(rs) => valueCells(ctx, rs),
	);
	const sorted = split.rows.toSorted(
		(a, b) => compareKeys(a.key.slice(0, 1), b.key.slice(0, 1)) || byTime(a, b),
	);
	const dims = (input.query.dimensions ?? []).length === 0 ? [[]] : ranked.map((g) => g.key);
	return fillBuckets(input, sorted, dims);
}

function answer(input: OracleInput): OracleResult {
	const { query } = input;
	const ctx: ValueCtx = { input, source: sourceOf(input.model, query.source) };
	const dimsKey = (row: SourceRow): Key =>
		(query.dimensions ?? []).map((d) => groupValue(input, row, d.member));
	const pass: Pass = { input, ctx, rows: factRows(input), dimsKey };
	const values = (rs: readonly SourceRow[]) => valueCells(ctx, rs);
	const grain = query.time?.grain !== undefined;
	const limit = query.limit === undefined ? {} : { limit: query.limit };
	const ranked = levels(pass.rows, dimsKey, values, { ...limit, rankBy: comparator(query, 0) });
	const kept = new Set(ranked.rows.map((g) => canonical(g.key)));
	const isKept = (row: SourceRow) => kept.has(canonical(dimsKey(row)));
	const ungrouped = !grain && (query.dimensions ?? []).length === 0;
	const groups: readonly Group<Cell[]>[] = ungrouped
		? [{ key: [], value: values(pass.rows) }]
		: grain
			? timeGroups(
					pass,
					pass.rows.filter((row) => isKept(row)),
					ranked.rows,
				)
			: ranked.rows;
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
		...(query.other === true && rest.length > 0 ? { other: perBucket(ctx, rest, grain) } : {}),
		...(query.total === true ? { totals: perBucket(ctx, pass.rows, grain) } : {}),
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
export function evaluate(input: OracleInput): OracleResult {
	if (unreadable(input)) {
		return {
			columns: columnsOf(input, input.query.time?.grain !== undefined),
			rows: [],
			unreadable: true,
		};
	}
	const main = answer(input);
	const second = comparisonQuery(input);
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
