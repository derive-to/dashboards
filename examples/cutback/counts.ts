import type { ResultCell } from "derive-dashboards/core";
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
