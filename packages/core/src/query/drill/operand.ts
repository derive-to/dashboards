import type { MeasureDef } from "../../model/types";

/** The column a measure reads row by row: a sum's or average's, a distinct count's; none for a count of rows or a ratio. */
export function operandColumn(def: MeasureDef): string | undefined {
	if ("of" in def && typeof def.of === "string") return def.of;
	return def.kind === "count" ? def.distinct : undefined;
}
