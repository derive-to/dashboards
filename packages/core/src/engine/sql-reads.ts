import { decimalColumns } from "../model/storage";
import { columnsLess } from "./numbers";
import { measureLayout, readLevel } from "./read";
import type { Reads } from "./reader";
import { type Decoded, decodeCells } from "./shape";
import { readPartition } from "./sql-partition";
import type { SqlPass } from "./sql-pass";

/**
 * The SQL reads of one query: every level a statement, with the shapes SQL gives besides:
 * ranking by any measure with an aggregate to order by, totals as windows over the groups when
 * every measure merges, and Other as the total less the kept groups when every measure adds up.
 */
export function sqlReads(pass: SqlPass): Reads {
	const { p } = pass;
	const additive = p.measures.every((m) => m.additive === true);
	const lessKept = (total: Decoded, kept: readonly (readonly unknown[])[]): Decoded => {
		const raw = columnsLess(total.raw, kept);
		return { ...total, raw, cells: decodeCells(measureLayout(p), raw) };
	};
	return {
		level: (level) => readLevel(pass, level),
		ranks: (index) => p.measures[index]?.order !== undefined,
		windowTotals: p.measures.every((m) => m.parts !== undefined),
		...(pass.b.dialect.groupingSets === true && p.staged === undefined && !additive
			? { partition: (order, limit) => readPartition(pass, order, limit) }
			: {}),
		// A NaN in any row of the comparison period is refused, so it is read whole.
		narrows: decimalColumns(pass.b.model, pass.query).length === 0,
		...(additive ? { lessKept } : {}),
	};
}
