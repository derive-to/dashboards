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
	// A float's shortest decimal text is exact (1.15 is "1.15"); multiplying it is not (114.99999).
	if (typeof cell === "number")
		return Number.isFinite(cell) ? parseExact(plainText(cell), scale) : undefined;
	if (typeof cell === "object" && cell !== null && "v" in cell) return parseExact(cell.v, scale);
	return undefined;
}

/** A float's shortest decimal text, written out where JavaScript would use an exponent (1e-7). */
const plainText = (n: number) => {
	const text = String(n);
	return /e/iu.test(text) ? n.toFixed(Math.min(decimalsOf(text), 100)) : text;
};

/** The decimal places a number's text holds, an exponent's included ("1e-7" has 7, "1.25e-3" has 5). */
function decimalsOf(text: string): number {
	const [mantissa = "", exponent = "0"] = text.toLowerCase().split("e");
	const places = mantissa.includes(".") ? (mantissa.split(".")[1]?.length ?? 0) : 0;
	return Math.max(0, places - Number(exponent));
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
			return decimalsOf(text);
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
	const places = { before: at("c1"), change: at("c2"), size: at("c3") };
	const total = answer.rows.find((r) => isAll(r));
	const other = answer.rows.findIndex((r) => isOther(r));
	const now = answer.columns.findIndex((c) => c.id.startsWith("m"));
	if (places.before < 0 || total === undefined || other < 0 || now < 0) return answer;
	const kept = answer.rows.filter((r) => !isAll(r) && !isOther(r));
	const row = answer.rows[other] ?? [];
	const cells = [total[places.before], row[now], ...kept.map((r) => r[places.before])];
	const filled = fillOther(row, cells, places);
	return filled === null
		? answer
		: { ...answer, rows: answer.rows.map((r, i) => (i === other ? filled : r)) };
}

/** Other's row with its value before, change and size of change, from the exact cells; null when one is not a number. */
function fillOther(
	row: Answered["rows"][number],
	cells: readonly (ResultCell | undefined)[],
	places: { before: number; change: number; size: number },
) {
	const scale = placesOf(cells);
	const read = cells.map((c) => units(c, scale));
	if (read.some((u) => u === undefined)) return null;
	const [whole = 0n, mine = 0n, ...others] = read.map((u) => u ?? 0n);
	const was = whole - others.reduce((a, b) => a + b, 0n);
	const exact = cells.some((c) => typeof c === "object" && c !== null);
	const filled = [...row];
	filled[places.before] = cellAt(was, scale, exact);
	if (places.change >= 0) filled[places.change] = cellAt(mine - was, scale, exact);
	if (places.size >= 0)
		filled[places.size] = cellAt(mine >= was ? mine - was : was - mine, scale, exact);
	return filled;
}
