import { resolveMeasure } from "../model/member";
import type { Model } from "../model/types";
import type { Cell, WireQuery } from "../query/types";
import { calcCell } from "./calc";
import { cellOf, exactNum } from "./number";

function zeroOf(model: Model, query: WireQuery, measure: string): Cell {
	const def = resolveMeasure(model, query.source, measure);
	if (def?.kind === "count") return { t: "int", v: "0" };
	if (def?.kind !== "sum") return null;
	return def.numeric === "float" ? 0 : cellOf(exactNum(0n, def.numeric.scale), false);
}

/** What an empty bucket holds: 0 for counts and sums, null for everything else; calcs follow. */
export function zeroValues(model: Model, query: WireQuery): Cell[] {
	const cells = new Map<string, Cell>();
	for (const m of query.measures) {
		cells.set(m.as, zeroOf(model, query, m.measure));
	}
	for (const c of query.calc ?? []) cells.set(c.as, calcCell(c.formula, cells));
	return [...query.measures, ...(query.calc ?? [])].map((entry) => cells.get(entry.as) ?? null);
}
