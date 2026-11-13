import { columnsLess } from "./numbers";
import { measureLayout, readLevel } from "./read";
import type { Reads } from "./reader";
import { type Decoded, decodeCells } from "./shape";
import type { SqlPass } from "./sql-pass";

/**
 * The SQL reads of one query: every level a statement, with the shapes SQL gives besides:
 * ranking by any measure with an aggregate to order by, totals as windows over the groups when
 * every measure merges, and Other as the total less the kept groups when every measure adds up.
 */
export function sqlReads(pass: SqlPass): Reads {
	const { p } = pass;
	const lessKept = (total: Decoded, kept: readonly (readonly unknown[])[]): Decoded => {
		const raw = columnsLess(total.raw, kept);
		return { ...total, raw, cells: decodeCells(measureLayout(p), raw) };
	};
	return {
		level: (level) => readLevel(pass, level),
		ranks: (index) => p.measures[index]?.order !== undefined,
		windowTotals: p.measures.every((m) => m.parts !== undefined),
		narrows: p.nan === undefined,
		...(p.measures.every((m) => m.additive === true) ? { lessKept } : {}),
	};
}
