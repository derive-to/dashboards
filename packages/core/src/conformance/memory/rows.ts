// The reference custom source, part one: one stored row, read as the custom contract says.
// It knows nothing of the engine or the oracle's access rules; it reads only the request.

import type {
	ReadExpr,
	ReadField,
	ReadFilter,
	ReadJoin,
	ReadTime,
	ReadValue,
} from "../../engine/custom/request";
import type { ExprFunction } from "../../model/types";
import { datePart } from "../../oracle/expr";
import { evaluateLeaf } from "../../oracle/filter";
import type { Calendar } from "../../query/types";
import { type Micros, parseTextTime } from "../../time/instant";
import { timeValue } from "../../time/stored";
import type { Primitive } from "../../types/primitives";
import { fold } from "../../value/casefold";
import { plainStored, type StoredValue } from "../../value/stored";

/**
 * A stored row: its columns, by name, as a driver gives them: plain values, a `bigint` (an
 * `int8`) or a `Date` (a `timestamptz`). Time and exact columns are read by their storage
 * (`readTime`, `readExact`); any other column as its plain value (`plainStored`).
 */
export type Row = Readonly<Record<string, StoredValue>>;

/** A stored column's plain value on a row. */
export const columnOf = (row: Row, column: string): Primitive => plainStored(row[column]);

/** What reading a row needs: every table's rows, and the request's calendar. */
type TimeRange = Extract<ReadFilter, { range: unknown }>["range"];
type Bounds = readonly [Micros | undefined, Micros | undefined];

export type Store = {
	tables: Readonly<Record<string, readonly Row[]>>;
	calendar: Calendar;
	ranges: WeakMap<TimeRange, Bounds>;
	/**
	 * Each value leaf's verdict by the value it was asked of: a read asks one leaf of many rows
	 * that share few values, and the truth table is the same for each.
	 */
	verdicts: WeakMap<Leaf, Map<Primitive, boolean>>;
	/** Each row's exact values as read, by column and form: a row is read by many levels. */
	exacts: WeakMap<Row, Map<string, bigint | null>>;
	/** Each restriction's tuples as text, read once for all the rows it is asked of. */
	tuples: WeakMap<object, ReadonlySet<string>>;
};

/** A store for one request over `tables`. */
export const storeOf = (tables: Store["tables"], calendar: Calendar): Store => ({
	tables,
	calendar,
	ranges: new WeakMap(),
	verdicts: new WeakMap(),
	exacts: new WeakMap(),
	tuples: new WeakMap(),
});

/** The stored rows a join reaches from `row`: every `on` pair equal and not null. */
function reached(store: Store, row: Row, join: ReadJoin): readonly Row[] {
	return (store.tables[join.table ?? join.to] ?? []).filter((target) =>
		join.on.every(([local, foreign]) => {
			const value = columnOf(row, local);
			return value !== null && value === columnOf(target, foreign);
		}),
	);
}

/** A time column's instant on a row: null when stored null or unread (counted by `unread`). */
export const instant = (store: Store, row: Row, time: ReadTime): Micros | null =>
	timeValue(time.storage, row[time.column], store.calendar);

const num = (v: Primitive) => (typeof v === "number" ? v : null);

const FUNCTIONS: Record<ExprFunction, (args: readonly Primitive[]) => Primitive> = {
	coalesce: (args) => args.find((a) => a !== null) ?? null,
	abs: ([x = null]) => (typeof x === "number" ? Math.abs(x) : null),
	round: ([x = null]) => (typeof x === "number" ? Math.round(x) : null),
	length: ([x = null]) => (typeof x === "string" ? Array.from(x).length : null),
	lower_fold: ([x = null]) => (typeof x === "string" ? fold(x) : null),
};

function arithmetic(op: "+" | "-" | "*", a: Primitive, b: Primitive): Primitive {
	const [x, y] = [num(a), num(b)];
	if (x === null || y === null) return null;
	return op === "+" ? x + y : op === "-" ? x - y : x * y;
}

type TimeExpr = Extract<ReadExpr, { datePart: unknown } | { elapsed: unknown }>;

/** A date part of an instant in the request's zone, or the microseconds between two. */
function timeExpr(store: Store, row: Row, expr: TimeExpr): Primitive {
	if ("datePart" in expr) {
		const at = instant(store, row, expr.of);
		return at === null ? null : datePart(expr.datePart, at, store.calendar.timezone);
	}
	const start = instant(store, row, expr.elapsed.start);
	const end = instant(store, row, expr.elapsed.end);
	return start === null || end === null ? null : Number(end - start);
}

/** The first branch whose condition holds, else the expression's `else`. */
function caseValue(store: Store, row: Row, expr: Extract<ReadExpr, { case: unknown }>): Primitive {
	const of = (e: ReadExpr) => evalExpr(store, row, e);
	const hit = expr.case.find((c) => evaluateLeaf(of(c.when.left), c.when.op, c.when.values));
	if (hit !== undefined) return of(hit.then);
	return expr.else === undefined ? null : of(expr.else);
}

/** An expression on one row; null in, null out. */
export function evalExpr(store: Store, row: Row, expr: ReadExpr): Primitive {
	const of = (e: ReadExpr) => evalExpr(store, row, e);
	if ("col" in expr) return columnOf(row, expr.col);
	if ("lit" in expr) return expr.lit;
	if ("op" in expr) return arithmetic(expr.op, of(expr.args[0]), of(expr.args[1]));
	if ("fn" in expr) return FUNCTIONS[expr.fn](expr.args.map((arg) => of(arg)));
	if ("case" in expr) return caseValue(store, row, expr);
	return timeExpr(store, row, expr);
}

function bucketValue(value: Extract<ReadValue, { kind: "bucket" }>, raw: Primitive): Primitive {
	if (typeof raw !== "number") return null;
	const index = value.edges.findIndex((edge) => raw < edge);
	return value.labels[index === -1 ? value.edges.length : index] ?? null;
}

/** A value read from a row of its own source. */
function ownValue(store: Store, row: Row, value: ReadValue): Primitive {
	if (value.kind === "bucket") return bucketValue(value, columnOf(row, value.of));
	if (value.kind === "expr") return evalExpr(store, row, value.expr);
	return columnOf(row, value.column);
}

/** A field's value on a row: through its join, the one seen row it reaches, or null. */
export function fieldValue(store: Store, row: Row, field: ReadField): Primitive {
	const { through } = field;
	if (through === undefined) return ownValue(store, row, field.value);
	const target = reached(store, row, through.join).find((r) => holds(store, r, through.seen));
	return target === undefined ? null : ownValue(store, target, field.value);
}

export const isCi = (field: ReadField) =>
	field.value.kind === "string" && field.value.collation === "ci";

type Leaf = Extract<ReadFilter, { op: unknown } | { range: unknown }>;

/** Whether a row passes one leaf: a field, a stored column, or a time range. */
function leaf(store: Store, row: Row, filter: Leaf): boolean {
	if ("range" in filter) {
		const range = filter.range;
		let bounds = store.ranges.get(range);
		if (bounds === undefined) {
			bounds = [parseTextTime(range.from), parseTextTime(range.to)];
			store.ranges.set(range, bounds);
		}
		const [start, end] = bounds;
		const at = instant(store, row, range.time);
		return at !== null && start !== undefined && end !== undefined && at >= start && at < end;
	}
	const value =
		"column" in filter ? columnOf(row, filter.column) : fieldValue(store, row, filter.field);
	return verdict(store, filter, value);
}

/** A value leaf's verdict on one value, asked once per value in a request (`Store.verdicts`). */
function verdict(
	store: Store,
	filter: Exclude<Leaf, { range: unknown }>,
	value: Primitive,
): boolean {
	let verdicts = store.verdicts.get(filter);
	if (verdicts === undefined) {
		verdicts = new Map();
		store.verdicts.set(filter, verdicts);
	}
	const known = verdicts.get(value);
	if (known !== undefined) return known;
	const collation = "field" in filter && isCi(filter.field) ? "ci" : "binary";
	const said = evaluateLeaf(value, filter.op, filter.values, collation);
	verdicts.set(value, said);
	return said;
}

/** Whether a row passes a filter. Every node is true or false. */
export function holds(store: Store, row: Row, filter: ReadFilter): boolean {
	if ("all" in filter) return filter.all.every((f) => holds(store, row, f));
	if ("any" in filter) return filter.any.some((f) => holds(store, row, f));
	if ("not" in filter) return !holds(store, row, filter.not);
	if ("exists" in filter) {
		const { join, where } = filter.exists;
		return reached(store, row, join).some((r) => holds(store, r, where));
	}
	return leaf(store, row, filter);
}
