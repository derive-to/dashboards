import {
	type Cell,
	formatExact,
	isMark,
	parseExact,
	type ResultCell,
} from "@derive-to/dashboards-core";
import type { Answered } from "./execute";

/** A cell's number as whole units of 10^-scale, or undefined for anything else. */
function units(cell: ResultCell | undefined, scale: number): bigint | undefined {
	if (typeof cell === "number")
		return Number.isInteger(cell * 10 ** scale)
			? BigInt(Math.round(cell * 10 ** scale))
			: undefined;
	if (typeof cell === "object" && cell !== null && "v" in cell) return parseExact(cell.v, scale);
	return undefined;
}

/** The places a set of cells needs to be added exactly: the most any of them has. */
const placesOf = (cells: readonly (ResultCell | undefined)[]) =>
	Math.max(
		0,
		...cells.map((c) => {
			const text =
				typeof c === "object" && c !== null && "v" in c
					? c.v
					: typeof c === "number"
						? String(c)
						: "";
			return text.includes(".") ? (text.split(".")[1]?.length ?? 0) : 0;
		}),
	);

/** A sum of units at a scale as a cell like the inputs: a number, or exact text. */
function cellAt(value: bigint, scale: number, exact: boolean): Cell {
	if (!exact) return Number(value) / 10 ** scale;
	return { t: scale === 0 ? "int" : "decimal", v: formatExact(value, scale) };
}

const isOther = (row: readonly ResultCell[]) => row.some((c) => isMark(c) && c.mark === "other");
const isAll = (row: readonly ResultCell[]) => row.some((c) => isMark(c) && c.mark === "all");

/**
 * A Breakdown of the change with Other's own change filled in: its value before is the
 * period's total before less the kept groups' before, exactly, so the listed changes add up to
 * the whole change. Its change and the size of its change follow. Left as it is when a value
 * is missing or not a number (a line that does not add up has no total to subtract from).
 */
export function otherChange(answer: Answered): Answered {
	const at = (id: string) => answer.columns.findIndex((c) => c.id === id);
	const [before, change, size] = [at("c1"), at("c2"), at("c3")];
	const total = answer.rows.find((r) => isAll(r));
	const other = answer.rows.findIndex((r) => isOther(r));
	const now = answer.columns.findIndex((c) => c.id.startsWith("m"));
	if (before < 0 || total === undefined || other < 0 || now < 0) return answer;
	const kept = answer.rows.filter((r) => !isAll(r) && !isOther(r));
	const row = answer.rows[other] ?? [];
	const cells = [total[before], row[now], ...kept.map((r) => r[before])];
	const scale = placesOf(cells);
	const read = cells.map((c) => units(c, scale));
	if (read.some((u) => u === undefined)) return answer;
	const [whole = 0n, mine = 0n, ...others] = read.map((u) => u ?? 0n);
	const was = whole - others.reduce((a, b) => a + b, 0n);
	const exact = cells.some((c) => typeof c === "object" && c !== null);
	const filled = [...row];
	filled[before] = cellAt(was, scale, exact);
	if (change >= 0) filled[change] = cellAt(mine - was, scale, exact);
	if (size >= 0) filled[size] = cellAt(mine >= was ? mine - was : was - mine, scale, exact);
	return { ...answer, rows: answer.rows.map((r, i) => (i === other ? filled : r)) };
}
