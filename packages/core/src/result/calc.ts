import type { Cell, FormulaNode } from "../query/types";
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
export function calcCell(formula: FormulaNode, cells: ReadonlyMap<string, Cell>): Cell {
	return cellOf(numberOf(formula, cells), hasDivision(formula));
}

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
