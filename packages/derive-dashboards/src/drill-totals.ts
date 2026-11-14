import {
	type Cell,
	isMark,
	type Model,
	type ResultCell,
	resolveMeasure,
	type WireQuery,
} from "@derive-to/dashboards-core";
import type { Answered } from "./execute";

/** A count or sum's cell as a number, an exact one from its digits; undefined for anything else. */
export const numberOf = (cell: Cell | ResultCell | undefined): number | undefined => {
	if (cell === undefined || cell === null) return undefined;
	if (typeof cell === "object") return "v" in cell ? Number(cell.v) : undefined;
	return typeof cell === "number" && Number.isFinite(cell) ? cell : undefined;
};

/** Whether every cut of the query keeps the rows it leaves out (as Other), so its rows add up to the whole. */
const whole = (query: WireQuery) =>
	(query.limit === undefined || query.other === true) &&
	(query.dimensions ?? []).every((d) => d.limit === undefined || d.other === true);

/**
 * The tile's own total of each line that adds up, from the answer it drew: its total row, or,
 * when its rows are the whole (no cut that drops rows, not truncated), their sum. The whole a
 * first step's share is of, so no statement reads it again.
 */
export function additiveTotals(
	model: Model,
	query: WireQuery,
	answer: Answered,
): Record<string, number> {
	if (answer.status === "truncated") return {};
	const lines = query.measures.filter(
		(m) => resolveMeasure(model, query.source, m.measure)?.merge === "sum",
	);
	const at = (id: string) => answer.columns.findIndex((c) => c.id === id);
	const dims = answer.columns.flatMap((c, i) => (c.id.startsWith("d") ? [i] : []));
	const isAll = (row: readonly ResultCell[]) =>
		dims.length > 0 &&
		dims.every((i) => {
			const cell = row[i] ?? null;
			return isMark(cell) && cell.mark === "all";
		});
	const all = answer.rows.filter((row) => isAll(row));
	const [total] = all;
	const single = query.time?.grain === undefined && all.length === 1 && total !== undefined;
	if (!single && !whole(query)) return {};
	const rows = single ? [total] : answer.rows.filter((row) => !isAll(row));
	const sums = lines.flatMap((m): [string, number][] => {
		const values = rows.map((row) => numberOf(row[at(m.id)]));
		if (values.some((v) => v === undefined)) return [];
		return [[m.id, values.reduce<number>((a, v) => a + (v ?? 0), 0)]];
	});
	return Object.fromEntries(sums);
}
