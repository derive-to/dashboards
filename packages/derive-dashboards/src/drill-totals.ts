import type { Cell, ResultCell } from "@derive-to/dashboards-core";

/** A count or sum's cell as a number, an exact one from its digits; undefined for anything else. */
export const numberOf = (cell: Cell | ResultCell | undefined): number | undefined => {
	if (cell === undefined || cell === null) return undefined;
	if (typeof cell === "object") return "v" in cell ? Number(cell.v) : undefined;
	return typeof cell === "number" && Number.isFinite(cell) ? cell : undefined;
};
