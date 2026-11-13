import { formulaRefs } from "../query/formulas";
import type { Cell, FormulaNode, RefOf, WireQuery } from "../query/types";
import { cellOf, combine, divide, type Num, numOf } from "./number";

function hasDivision(node: FormulaNode): boolean {
	if (!("op" in node)) return false;
	return node.op === "/" || node.args.some(hasDivision);
}

type Cells = ReadonlyMap<string, Cell>;

/** The cells a formula reads: the group's own, and the rows its `of` refs name. */
type Rows = { own: Cells } & { [K in RefOf]?: Cells | undefined };

function abs(value: Num): Num {
	if (!value.exact) return { exact: false, x: Math.abs(value.x) };
	return { ...value, n: value.n < 0n ? -value.n : value.n, d: value.d < 0n ? -value.d : value.d };
}

/** A ref's number: from the group's own row, or from the reference row it names. */
function refNumber(node: Extract<FormulaNode, { ref: string }>, rows: Rows): Num | null {
	const cells = node.of === undefined ? rows.own : rows[node.of];
	return cells === undefined ? null : numOf(cells.get(node.ref) ?? null);
}

function numberOf(node: FormulaNode, rows: Rows): Num | null {
	if ("lit" in node)
		return Number.isInteger(node.lit)
			? { exact: true, n: BigInt(node.lit), d: 1n, scale: 0 }
			: { exact: false, x: node.lit };
	if ("ref" in node) return refNumber(node, rows);
	if (node.op === "abs") {
		const value = numberOf(node.args[0], rows);
		return value === null ? null : abs(value);
	}
	const [a, b] = [numberOf(node.args[0], rows), numberOf(node.args[1], rows)];
	if (a === null || b === null) return null;
	return node.op === "/" ? divide(a, b) : combine(node.op, a, b);
}

/**
 * A calc, from the cells it reads. Exact operands stay exact until the one rounding at the
 * end; a quotient keeps at least 6 places. Null in, a row that is not there, or division by
 * zero, is null.
 */
function calcCell(formula: FormulaNode, rows: Rows): Cell {
	return cellOf(numberOf(formula, rows), hasDivision(formula));
}

const reads = (node: FormulaNode, of: RefOf): boolean => formulaRefs(node).some((r) => r.of === of);

/** Whether a formula reads another row than the group's own. */
export const readsAround = (node: FormulaNode): boolean =>
	formulaRefs(node).some((r) => r.of !== undefined);

/**
 * A reference row's cells by alias: its measures, then each calc that reads only its own
 * row. A calc that reads around is not defined there, so no reference names it.
 */
function referenceCells(query: WireQuery, measures: readonly Cell[]): Map<string, Cell> {
	const cells = new Map<string, Cell>(query.measures.map((m, i) => [m.id, measures[i] ?? null]));
	for (const c of query.calc ?? [])
		cells.set(c.id, readsAround(c.formula) ? null : calcCell(c.formula, { own: cells }));
	return cells;
}

/** The rows a formula reads besides the group's own, as their measure cells. */
export type CalcRefs = { [K in RefOf]?: readonly Cell[] };

/**
 * A row's values: its measures, then its calcs in order, each reading earlier entries of its
 * own row and, through `total` and `previous` refs, the reference rows in `refs`.
 */
export function valueRow(query: WireQuery, measures: readonly Cell[], refs: CalcRefs = {}): Cell[] {
	const own = new Map<string, Cell>(query.measures.map((m, i) => [m.id, measures[i] ?? null]));
	const reference = (cells: readonly Cell[] | undefined) =>
		cells === undefined ? undefined : referenceCells(query, cells);
	const rows: Rows = {
		own,
		total: reference(refs.total),
		bucket: reference(refs.bucket),
		previous: reference(refs.previous),
	};
	for (const c of query.calc ?? []) own.set(c.id, calcCell(c.formula, rows));
	return [...query.measures, ...(query.calc ?? [])].map((e) => own.get(e.id) ?? null);
}

/** Whether a query has a calc that reads a total (of the range or a bucket), or the comparison period. */
export const readsTotal = (query: WireQuery) =>
	(query.calc ?? []).some((c) => reads(c.formula, "total") || reads(c.formula, "bucket"));
export const readsPrevious = (query: WireQuery) =>
	(query.calc ?? []).some((c) => reads(c.formula, "previous"));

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
