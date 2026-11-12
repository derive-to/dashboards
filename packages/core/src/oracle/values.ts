import { resolveMeasure } from "../model/member";
import type { MeasureDef, SourceDef } from "../model/types";
import type { BoundFilter, WireFilter } from "../query/filter";
import type { Cell } from "../query/types";
import { calcCell } from "../result/calc";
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

/** Every measure, then every calc, for one group's rows. */
export function valueCells(ctx: ValueCtx, rows: readonly SourceRow[]): Cell[] {
	const { query } = ctx.input;
	const cells = new Map<string, Cell>();
	for (const m of query.measures) {
		const def = resolveMeasure(ctx.input.model, ctx.input.query.source, m.measure);
		if (def === undefined)
			throw new OracleError("MEASURE_UNKNOWN", `"${m.measure}" is not a measure.`);
		cells.set(m.as, cellFor(ctx, rows, def, m.filter));
	}
	for (const c of query.calc ?? []) cells.set(c.as, calcCell(c.formula, cells));
	return [...query.measures, ...(query.calc ?? [])].map((entry) => cells.get(entry.as) ?? null);
}
