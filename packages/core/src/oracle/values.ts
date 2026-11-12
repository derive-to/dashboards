import { resolveMeasure } from "../model/member";
import type { MeasureDef, SourceDef } from "../model/types";
import type { BoundFilter, WireFilter } from "../query/filter";
import type { Cell, RefOf } from "../query/types";
import { readsPrevious, readsTotal, valueRow } from "../result/calc";
import { OracleError, type OracleInput, type SourceRow } from "./data";
import { measureCell } from "./measure";
import { readerFor } from "./members";
import { evaluateFilter } from "./tree";

export type ValueCtx = { input: OracleInput; source: SourceDef };

function narrowed(
	ctx: ValueCtx,
	rows: readonly SourceRow[],
	filters: readonly (WireFilter | undefined)[],
) {
	const reader = readerFor(ctx.input);
	const active = filters.filter((f): f is BoundFilter => f !== undefined);
	return rows.filter((row) => active.every((filter) => evaluateFilter(filter, row, reader)));
}

/** One measure over a group: its own `where` and the query line's filter narrow the rows first. */
function cellFor(
	ctx: ValueCtx,
	rows: readonly SourceRow[],
	def: MeasureDef,
	filter?: WireFilter,
): Cell {
	const own = narrowed(ctx, rows, ["where" in def ? def.where : undefined, filter]);
	const byName = (name: string): Cell => {
		const operand = ctx.source.measures[name];
		if (operand === undefined)
			throw new OracleError("MEASURE_UNKNOWN", `There is no measure "${name}".`);
		return cellFor(ctx, rows, operand, filter);
	};
	return measureCell(ctx, own, def, byName);
}

function measureCells(ctx: ValueCtx, rows: readonly SourceRow[]): Cell[] {
	return ctx.input.query.measures.map((m) => {
		const def = resolveMeasure(ctx.input.model, ctx.input.query.source, m.measure);
		if (def === undefined)
			throw new OracleError("MEASURE_UNKNOWN", `"${m.measure}" is not a measure.`);
		return cellFor(ctx, rows, def, m.filter);
	});
}

/**
 * The rows a formula reads besides the group's own: every row of the range, every row of the
 * group's time bucket, and the group's rows in the comparison period.
 */
export type Around = { [K in RefOf]?: readonly SourceRow[] };

/** Every measure, then every calc, for one group's rows. */
export function valueCells(ctx: ValueCtx, rows: readonly SourceRow[], around: Around = {}): Cell[] {
	const { query } = ctx.input;
	const { total, bucket, previous } = around;
	const totals = readsTotal(query);
	return valueRow(query, measureCells(ctx, rows), {
		...(total !== undefined && totals ? { total: measureCells(ctx, total) } : {}),
		...(bucket !== undefined && totals ? { bucket: measureCells(ctx, bucket) } : {}),
		...(previous !== undefined && readsPrevious(query)
			? { previous: measureCells(ctx, previous) }
			: {}),
	});
}
