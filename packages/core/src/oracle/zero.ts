import { resolveMeasure } from "../model/member";
import type { Cell } from "../query/types";
import { calcCell } from "./calc";
import type { OracleInput } from "./data";
import { cellOf, exactNum } from "./number";

function zeroOf(input: OracleInput, measure: string): Cell {
	const def = resolveMeasure(input.model, input.query.source, measure);
	if (def?.kind === "count") return { t: "int", v: "0" };
	if (def?.kind !== "sum") return null;
	return def.numeric === "float" ? 0 : cellOf(exactNum(0n, def.numeric.scale), false);
}

/** What an empty bucket holds: 0 for counts and sums, null for everything else; calcs follow. */
export function zeroValues(input: OracleInput): Cell[] {
	const { query } = input;
	const cells = new Map<string, Cell>();
	for (const m of query.measures) {
		cells.set(m.as, zeroOf(input, m.measure));
	}
	for (const c of query.calc ?? []) cells.set(c.as, calcCell(c.formula, cells));
	return [...query.measures, ...(query.calc ?? [])].map((entry) => cells.get(entry.as) ?? null);
}
