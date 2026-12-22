import {
	canonical,
	type ResultCell,
	type StoredQuery,
	type TileAnswer,
	toWire,
} from "derive-dashboards/core";
export function integer(cell: ResultCell | undefined) {
	if (typeof cell === "number" && Number.isSafeInteger(cell) && cell >= 0) return BigInt(cell);
	return typeof cell === "object" &&
		cell !== null &&
		"t" in cell &&
		cell.t === "int" &&
		/^\d+$/u.test(cell.v)
		? BigInt(cell.v)
		: undefined;
}

// A sum can exceed the safe integer range even when all three counts fit.
export function splitOf(daily: bigint, free: bigint, players: bigint) {
	return [
		["daily", "Daily only", players - free],
		["both", "Played both", daily + free - players],
		["free", "Free Play only", players - daily],
	] as const;
}

// Only compare counts of the same browsers. The saved filters can change in the
// editor, and a dashboard pick may reach one answer but not the other.
type Scope = Pick<TileAnswer["receipt"], "filter" | "coverage" | "range">;
export function population(query: StoredQuery | undefined, receipt: Scope) {
	if (query?.source !== "plays" || receipt.coverage.dropped.length > 0) return;
	if (query.measures.some((m) => m.filter !== undefined || m.params !== undefined)) return;
	const { wire } = toWire(query);
	return canonical([
		wire.source,
		wire.filters ?? null,
		wire.time ?? null,
		wire.params ?? null,
		receipt.filter,
		receipt.range ?? null,
		receipt.coverage.applied,
	]);
}
