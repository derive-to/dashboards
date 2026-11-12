import { canonical } from "../document/canonical";
import type { Cell } from "../query/types";
import { type OracleInput, type SourceRow, sourceOf } from "./data";
import { factRows } from "./facts";
import { compareKeys, type Key, levels } from "./levels";
import { groupLabels, groupValue } from "./members";
import { comparator } from "./order";
import { bucketOf } from "./time-value";
import { type ValueCtx, valueCells } from "./values";

/** Rows are `[bucket?, ...dimensions, ...measures, ...calcs]`; Other and totals have one row per bucket. */
export type OracleResult = {
	columns: string[];
	rows: Cell[][];
	other?: Cell[][];
	totals?: Cell[][];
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

/**
 * The reference answer to a query over plain rows. Every engine must give the same answer.
 * It applies tenant, row policy, locks and required filters as data, so a planner bug
 * shows up as a wrong answer.
 *
 * With a limit, groups are ranked over the whole range first; with a time grain the kept
 * groups are then split by bucket. Other and totals are computed from rows, per bucket.
 */
export function evaluate(input: OracleInput): OracleResult {
	const ctx: ValueCtx = { input, source: sourceOf(input.model, input.query.source) };
	const { query } = input;
	const grain = query.time?.grain !== undefined;
	const dimsKey = (row: SourceRow): Key =>
		(query.dimensions ?? []).map((d) => groupValue(input, row, d.member));
	const values = (rs: readonly SourceRow[]) => valueCells(ctx, rs);
	const rows = factRows(input);
	const limit = query.limit === undefined ? {} : { limit: query.limit };
	const ranked = levels(rows, dimsKey, values, { ...limit, rankBy: comparator(query, 0) });
	const kept = new Set(ranked.rows.map((g) => canonical(g.key)));
	const isKept = (row: SourceRow) => kept.has(canonical(dimsKey(row)));
	const byTime = comparator(query, 1);
	const ungrouped = !grain && (query.dimensions ?? []).length === 0;
	const output = ungrouped
		? [{ key: [], value: values(rows) }]
		: grain
			? levels(
					rows.filter((row) => isKept(row)),
					(row) => [bucketOf(input, row), ...dimsKey(row)],
					values,
				).rows.toSorted((a, b) => compareKeys(a.key.slice(0, 1), b.key.slice(0, 1)) || byTime(a, b))
			: ranked.rows;
	const rest = rows.filter((row) => !isKept(row));
	const labels = groupLabels(input, rows, dimsKey);
	const relabel = (key: Key, withTime: boolean): Key => {
		const dims = withTime ? key.slice(1) : key;
		const shown = labels.get(canonical(dims)) ?? dims;
		return withTime ? [key[0] ?? null, ...shown] : shown;
	};
	return {
		columns: columnsOf(input, grain),
		rows: output.map((g) => [...relabel(g.key, grain), ...g.value]),
		...(query.other === true && rest.length > 0 ? { other: perBucket(ctx, rest, grain) } : {}),
		...(query.total === true ? { totals: perBucket(ctx, rows, grain) } : {}),
	};
}
