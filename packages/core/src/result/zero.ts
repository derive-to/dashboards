import { resolveMeasure } from "../model/member";
import type { Model } from "../model/types";
import type { Cell, WireQuery } from "../query/types";
import { valueRow } from "./calc";
import { cellOf, exactNum } from "./number";

function zeroOf(model: Model, query: WireQuery, measure: string): Cell {
	const def = resolveMeasure(model, query.source, measure);
	if (def?.kind === "count") return { t: "int", v: "0" };
	if (def?.kind !== "sum") return null;
	return def.numeric === "float" ? 0 : cellOf(exactNum(0n, def.numeric.scale), false);
}

/** What an empty bucket holds: 0 for counts and sums, null for everything else; calcs follow, and one that reads another row is null. */
export function zeroValues(model: Model, query: WireQuery): Cell[] {
	return valueRow(
		query,
		query.measures.map((m) => zeroOf(model, query, m.measure)),
	);
}
