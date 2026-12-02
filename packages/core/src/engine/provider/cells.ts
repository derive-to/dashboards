import { EngineError } from "../../error/refusal";
import { resolveMeasure } from "../../model/member";
import type { MeasureDef, Model } from "../../model/types";
import type { Cell, WireQuery } from "../../query/types";
import { cellOf, exactNum } from "../../result/number";
import { exactOf, floatOf, intOf } from "../custom/cells";
import type { HostCell } from "../custom/request";

/** How one measure's cell is read from a provider's answer. */
export type MeasureCell = (cell: HostCell | undefined) => Cell;

const count: MeasureCell = (cell) => ({ t: "int", v: intOf(cell).toString() });

const exact =
	(scale: number): MeasureCell =>
	(cell) => {
		const minor = exactOf(cell, scale);
		return minor === null ? null : cellOf(exactNum(minor, scale), false);
	};

/**
 * A measure's cell, already computed by the provider: a count is a whole number, an exact
 * sum, least or greatest is decimal text at its scale, and anything else (an average, a
 * percentile, a ratio, a float) is a number.
 */
function cellOfMeasure(def: MeasureDef): MeasureCell {
	if (def.kind === "count") return count;
	const summed = def.kind === "sum" || def.kind === "min" || def.kind === "max";
	return summed && def.numeric !== "float" ? exact(def.numeric.scale) : floatOf;
}

/** Each query measure's reader, in the query's order. */
export function measureCells(model: Model, query: WireQuery): MeasureCell[] {
	return query.measures.map((m) => {
		const def = resolveMeasure(model, query.source, m.measure);
		if (def === undefined)
			throw new EngineError("MEASURE_UNKNOWN", `There is no measure "${m.measure}".`);
		return cellOfMeasure(def);
	});
}
