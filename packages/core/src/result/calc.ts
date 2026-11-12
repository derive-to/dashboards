import type { Cell, FormulaNode, WireQuery } from "../query/types";
import { cellOf, combine, divide, type Num, numOf } from "./number";

function hasDivision(node: FormulaNode): boolean {
	if (!("op" in node)) return false;
	return node.op === "/" || node.args.some(hasDivision);
}

function numberOf(node: FormulaNode, cells: ReadonlyMap<string, Cell>): Num | null {
	if ("lit" in node)
		return Number.isInteger(node.lit)
			? { exact: true, n: BigInt(node.lit), d: 1n, scale: 0 }
			: { exact: false, x: node.lit };
	if ("ref" in node) return numOf(cells.get(node.ref) ?? null);
	const [a, b] = [numberOf(node.args[0], cells), numberOf(node.args[1], cells)];
	if (a === null || b === null) return null;
	return node.op === "/" ? divide(a, b) : combine(node.op, a, b);
}

/**
 * A calc, from its operands' cells. Exact operands stay exact until the one rounding at the
 * end; a quotient keeps at least 6 places. Null in, or division by zero, is null.
 */
function calcCell(formula: FormulaNode, cells: ReadonlyMap<string, Cell>): Cell {
	return cellOf(numberOf(formula, cells), hasDivision(formula));
}

type Calc = NonNullable<WireQuery["calc"]>[number];
type Cells = ReadonlyMap<string, Cell>;

const HUNDRED: Num = { exact: true, n: 100n, d: 1n, scale: 0 };

function abs(value: Num): Num {
	if (!value.exact) return { exact: false, x: Math.abs(value.x) };
	return { ...value, n: value.n < 0n ? -value.n : value.n, d: value.d < 0n ? -value.d : value.d };
}

function percentOf(part: Num | null, whole: Num | null): Num | null {
	const ratio = part === null || whole === null ? null : divide(part, whole);
	return ratio === null ? null : combine("*", ratio, HUNDRED);
}

/**
 * A calc with a function, from its formula on this row and on the row it reads: the total
 * for `share`, the comparison period's row for `change`. Without that row, null.
 */
function fnCell(calc: Calc, own: Cells, other: Cells | undefined): Cell {
	if (other === undefined) return null;
	const [now, then] = [numberOf(calc.formula, own), numberOf(calc.formula, other)];
	if (now === null || then === null) return null;
	if (calc.fn === "share") return cellOf(percentOf(now, then), true);
	if (calc.format === "percent") return cellOf(combine("-", now, then), hasDivision(calc.formula));
	return cellOf(percentOf(combine("-", now, then), abs(then)), true);
}

/** Measure cells by alias, then each calc without a function, which reads only its own row. */
function aliasCells(query: WireQuery, measures: readonly Cell[]): Map<string, Cell> {
	const cells = new Map<string, Cell>(query.measures.map((m, i) => [m.as, measures[i] ?? null]));
	for (const c of query.calc ?? [])
		cells.set(c.as, c.fn === undefined ? calcCell(c.formula, cells) : null);
	return cells;
}

/** The rows a function reads, as their measure cells. */
export type CalcRefs = { total?: readonly Cell[]; previous?: readonly Cell[] };

/**
 * A row's values: its measures, then its calcs in order. A calc with a function reads its
 * reference row from `refs`; no calc reads a calc with a function.
 */
export function valueRow(query: WireQuery, measures: readonly Cell[], refs: CalcRefs = {}): Cell[] {
	const own = aliasCells(query, measures);
	const total = refs.total === undefined ? undefined : aliasCells(query, refs.total);
	const previous = refs.previous === undefined ? undefined : aliasCells(query, refs.previous);
	for (const c of query.calc ?? []) {
		if (c.fn !== undefined) own.set(c.as, fnCell(c, own, c.fn === "share" ? total : previous));
	}
	return [...query.measures, ...(query.calc ?? [])].map((e) => own.get(e.as) ?? null);
}

/** Whether a query has a calc that reads the total, or one that reads the comparison period. */
export const readsTotal = (query: WireQuery) => (query.calc ?? []).some((c) => c.fn === "share");
export const readsPrevious = (query: WireQuery) =>
	(query.calc ?? []).some((c) => c.fn === "change");

function toFloat(value: Num): number {
	return value.exact ? Number(value.n) / Number(value.d) : value.x;
}

function sign(difference: bigint | number): number {
	return difference > 0 ? 1 : difference < 0 ? -1 : 0;
}

/** Numeric order of two cells. Callers put nulls last before asking. */
export function compareCells(a: Cell, b: Cell): number {
	const [x, y] = [numOf(a), numOf(b)];
	if (x === null || y === null) return 0;
	if (x.exact && y.exact) return sign(x.n * y.d - y.n * x.d);
	return sign(toFloat(x) - toFloat(y));
}
