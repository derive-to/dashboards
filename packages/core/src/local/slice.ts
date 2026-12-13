// Local answers, part one: what a tile needs to be answered from a slice, the slice's query, and
// a tile answered from a slice's rows by the library's own engine over the in-memory reference
// source. Nothing here names a host: what may be answered locally is read from the model alone
// (each measure's kind and merge rule, each dimension's `total`), and a server reads a slice as
// it reads any other query, under the same viewer, locks and required filters.

import { memorySource } from "../conformance/memory/source";
import { customReader } from "../engine/custom/reader";
import type { CustomSource, HostCell, ReadMeasure, ReadOperand } from "../engine/custom/request";
import { readQuery } from "../engine/read-query";
import type { Answer } from "../engine/types";
import { readExact } from "../exact/stored";
import { parseMemberId, resolveDimension, resolveMeasure } from "../model/member";
import type { DimensionDef, MeasureDef, Model, Numeric } from "../model/types";
import { evaluateLeaf } from "../oracle/filter";
import { andOf, type ValueLeaf, type WireFilter } from "../query/filter";
import type { Calendar, Cell, FormulaNode, ResolvedRange, WireQuery } from "../query/types";
import { bucketStart, labelStart } from "../time/bucket";
import { comparisonSpan } from "../time/compare";
import { type Micros, parseTextTime } from "../time/instant";
import { requestInstant, resolveRange, type Span } from "../time/range";
import type { Moment } from "../time/temporal";
import type { Primitive } from "../types/primitives";
import { canonical } from "../value/canonical";

export type { Unfit } from "./unfit";

import type { Unfit } from "./unfit";

/** One measure column of a slice: a measure, with the tile entry's own filter. */
export type Column = { measure: string; filter?: WireFilter };

/** What a tile asks of a slice: its measure columns, its fields, and the days it reads. */
export type Fit = {
	columns: readonly Column[];
	/** The tile's own dimensions, in its order. */
	dimensions: readonly string[];
	/** Those of its dimensions whose groups do not add up (`total: false`). */
	overlapping: readonly string[];
	span: Span;
	/** Whether its days end inside a day (at now): a slice answers it only if it ends there too. */
	partial: boolean;
};

/** One read the server answers once, and the browser regroups for each pick. */
export type Slice = {
	source: string;
	/** The time dimension the slice is read by, by day. */
	clock: string;
	/** The filters every tile it answers shares (the widget's and the dashboard's). */
	filters?: WireFilter;
	/** The dimensions it is grouped by besides the day: the tiles' and the filter controls'. */
	fields: readonly string[];
	columns: readonly Column[];
	range: ResolvedRange;
};

/**
 * A slice's rows, as the in-memory source reads them, and the calendar its days are in. Each
 * pick narrows the rows once, and every tile of the tab reads the narrowed rows (`narrowed`).
 */
export type SliceRows = {
	slice: Slice;
	calendar: Calendar;
	rows: readonly Row[];
	/** The rows each set of held picks leaves, as one source every tile reads (`heldSource`). */
	narrowed: Map<string, CustomSource>;
	/** Whether each exact column, at a scale, reads whole (`readsWhole`): asked once. */
	whole: Map<string, boolean>;
};
type Row = Readonly<Record<string, Primitive>>;

/** The most dimensions and measures one query takes (`WireQuery`): a slice's fields and columns too. */
export const MOST_FIELDS = 10;
export const MOST_COLUMNS = 20;

/** A column's identity: its measure and its entry's own filter. Two tiles that read one share it. */
export const columnKey = (c: Column) => canonical({ measure: c.measure, filter: c.filter ?? null });

/**
 * Whether a measure's value over many groups is its groups' values combined by its merge rule,
 * to the digit. A float sum is not: summed by day first, its rounding differs from the rows'
 * (1e16 + 1 - 1e16 by row is 0; by day it can be 1).
 */
function combines(def: MeasureDef): boolean {
	if (def.params !== undefined) return false;
	if (def.kind === "count") return def.distinct === undefined && def.merge === "sum";
	if (def.kind === "sum") return def.merge === "sum" && def.numeric !== "float";
	return (def.kind === "min" || def.kind === "max") && def.merge === def.kind;
}

/** The columns one measure entry reads: itself, or a ratio's two parts, each with its filter. */
function columnsOf(
	model: Model,
	source: string,
	entry: WireQuery["measures"][number],
): Column[] | undefined {
	const def = resolveMeasure(model, source, entry.measure);
	if (def === undefined || entry.params !== undefined) return undefined;
	const filter = entry.filter === undefined ? {} : { filter: entry.filter };
	if (def.kind !== "ratio")
		return combines(def) ? [{ measure: entry.measure, ...filter }] : undefined;
	const parts = [def.numerator, def.denominator].map((name) => `${source}.${name}`);
	const fit = parts.every((id) => {
		const part = resolveMeasure(model, source, id);
		return part !== undefined && combines(part);
	});
	return fit ? parts.map((measure) => ({ measure, ...filter })) : undefined;
}

/**
 * A field a slice can be grouped by: the source's own (not through a join), of plain values
 * (not time), with no parameters. The one rule for a tile's dimension, a control's field and a
 * field a pick narrows by; `holdable` adds that its groups add up.
 */
function fieldOf(model: Model, source: string, member: string): DimensionDef | undefined {
	if (parseMemberId(member)?.join !== undefined) return undefined;
	const def = resolveDimension(model, source, member)?.dimension;
	if (def?.kind === "number" && def.storage === "decimal") return undefined;
	return def === undefined || def.kind === "time" || def.params !== undefined ? undefined : def;
}

/**
 * A field a slice can hold for a filter (a control's, or one a pick narrows by) and the browser
 * compare as the server does: a slice field (`fieldOf`) whose groups add up.
 */
export function holdable(model: Model, source: string, member: string): boolean {
	const def = fieldOf(model, source, member);
	return def !== undefined && def.total !== false;
}

/**
 * Whether a field's group label depends on which rows are read: one compared without case is
 * labelled by the least spelling among its rows, which a slice of other days or picks does not
 * keep. It is held for a filter (compared without case, as the server does), never grouped by.
 */
const labelledByRows = (def: DimensionDef | undefined) =>
	def?.kind === "string" && def.collation === "ci";

/** Whether a query groups by a field labelled by the rows read (`labelledByRows`): the server's. */
const groupsByRows = (model: Model, query: WireQuery) =>
	(query.dimensions ?? []).some((d) => labelledByRows(fieldOf(model, query.source, d.member)));

/** Whether an instant starts a day in the calendar. */
const startsDay = (at: Micros, calendar: Calendar) => bucketStart(at, "day", calendar) === at;

/** The days a query reads, its comparison's included: none where either cuts a day. */
function daysRead(query: WireQuery, now: Micros, calendar: Calendar): Span | "range" {
	const time = query.time;
	if (time === undefined) return "range";
	const span = resolveRange(time.range, now, calendar);
	if (span === undefined) return "range";
	const spans = [
		span,
		...(time.compare === undefined ? [] : [comparisonSpan(time, span, calendar)]),
	];
	// A range that ends now reads the current day so far, as the slice read at that now does.
	const whole = spans.every(
		(s) => startsDay(s.from, calendar) && (s.to === now || startsDay(s.to, calendar)),
	);
	if (!whole) return "range";
	return {
		from: spans.reduce((a, s) => (s.from < a ? s.from : a), span.from),
		to: spans.reduce((a, s) => (s.to > a ? s.to : a), span.to),
	};
}

/** Whether a query asks for Other: of its limit, or of a dimension's own. */
const asksOther = (query: WireQuery) =>
	query.other === true || (query.dimensions ?? []).some((d) => d.other === true);

/** Why a query's shape keeps it on the server, before any member is read: none where it may be local. */
function shapeUnfit(query: WireQuery, other: boolean | undefined): Unfit | undefined {
	const asks = [query, ...query.measures, ...(query.dimensions ?? [])];
	if (asks.some((a) => a.params !== undefined)) return "params";
	if (query.time === undefined) return "no-time";
	if (query.time.grain === "hour") return "grain";
	return asksOther(query) && other === false ? "other" : undefined;
}

/** Whether a formula reads the total or the bucket: a whole over every group. */
const readsWhole = (f: FormulaNode): boolean =>
	"ref" in f ? f.of === "total" || f.of === "bucket" : "args" in f && f.args.some(readsWhole);

/** Whether a query reads a whole beside its groups: a total, Other, the range's whole, a share of it. */
function readsAWhole(query: WireQuery): boolean {
	const calcs = (query.calc ?? []).some((c) => readsWhole(c.formula));
	return query.total === true || asksOther(query) || query.time?.whole === true || calcs;
}

/** Every column a query's measure entries read, once each; none where one does not combine. */
function columnsRead(model: Model, query: WireQuery): Column[] | undefined {
	const columns: Column[] = [];
	for (const entry of query.measures) {
		const read = columnsOf(model, query.source, entry);
		if (read === undefined) return undefined;
		for (const c of read) if (!columns.some((k) => columnKey(k) === columnKey(c))) columns.push(c);
	}
	return columns;
}

/**
 * What a composed tile query asks of a slice, or why the server answers it. `other` says
 * whether the host gives Other (`QueryProvider.other`): a slice answers Other only where the
 * host would.
 */
export function localFit(
	model: Model,
	query: WireQuery,
	at: { now: Moment; calendar: Calendar; other?: boolean },
): Fit | { unfit: Unfit } {
	const shape = shapeUnfit(query, at.other);
	if (shape !== undefined) return { unfit: shape };
	const columns = columnsRead(model, query);
	if (columns === undefined) return { unfit: "measure" };
	const dimensions = (query.dimensions ?? []).map((d) => d.member);
	const defs = dimensions.map((member) => fieldOf(model, query.source, member));
	if (defs.some((d) => d === undefined || labelledByRows(d))) return { unfit: "dimension" };
	if (dimensions.length > MOST_FIELDS || columns.length > MOST_COLUMNS) return { unfit: "wide" };
	const span = daysRead(query, requestInstant(at.now), at.calendar);
	if (span === "range") return { unfit: "range" };
	const overlapping = dimensions.filter((_, i) => defs[i]?.total === false);
	if (overlapping.length > 0 && readsAWhole(query)) return { unfit: "overlap" };
	return { columns, dimensions, overlapping, span, partial: !startsDay(span.to, at.calendar) };
}

/** The query a server answers for a slice: its fields and columns, by day, over its range. */
export function sliceQuery(slice: Slice): WireQuery {
	return {
		kind: "aggregate",
		source: slice.source,
		measures: slice.columns.map((c, i) => ({
			id: `m${i + 1}`,
			measure: c.measure,
			...(c.filter === undefined ? {} : { filter: c.filter }),
		})),
		...(slice.fields.length === 0
			? {}
			: { dimensions: slice.fields.map((member, i) => ({ id: `d${i + 1}`, member })) }),
		time: { dimension: slice.clock, grain: "day", range: slice.range },
		...(slice.filters === undefined ? {} : { filters: slice.filters }),
	};
}

/** A cell as a stored value: an exact number as its text, anything else as it is. */
const storedOf = (cell: Cell | undefined): Primitive =>
	cell !== null && typeof cell === "object" ? cell.v : (cell ?? null);

/**
 * A slice's answer as rows: each day as the instant it starts (in epoch milliseconds, read
 * without parsing), each field and column by its place. Refused (undefined) when the answer is not
 * every group (cut short, or unreadable), or a row is not one of the slice's (another width, or a
 * day the calendar does not read).
 */
export function sliceRows(
	slice: Slice,
	answer: { rows: readonly (readonly Cell[])[]; truncated?: true; unreadable?: true },
	calendar: Calendar,
): SliceRows | undefined {
	if (answer.truncated === true || answer.unreadable === true) return undefined;
	// A day's label read once: a slice holds many rows of each day.
	const days = new Map<string, number | null>();
	const dayOf = (label: string) => {
		const known = days.get(label);
		if (known !== undefined) return known;
		const start = labelStart(label, "day", calendar);
		const at = start === undefined ? null : Number(start / 1000n);
		days.set(label, at);
		return at;
	};
	// A row of another width, or with a day that is no day of the calendar, is no slice's: the
	// slice is refused whole, and its tiles are the server's.
	const width = 1 + slice.fields.length + slice.columns.length;
	const rows: Row[] = [];
	for (const [k, cells] of answer.rows.entries()) {
		const [day, ...rest] = cells;
		const t = typeof day === "string" ? dayOf(day) : null;
		if (cells.length !== width || t === null) return undefined;
		const row: Record<string, Primitive> = { k, t };
		for (const i of slice.fields.keys()) row[`f${i}`] = storedOf(rest[i]);
		for (const i of slice.columns.keys()) row[`c${i}`] = storedOf(rest[slice.fields.length + i]);
		rows.push(row);
	}
	return { slice, calendar, rows, narrowed: new Map(), whole: new Map() };
}

/**
 * Whether every value of an exact slice column reads as a number at its scale. A day's subtotal
 * can pass the operand bound (`OPERAND_LIMIT`) that each row is below: read back, it would be no
 * value and drop its day, where the server sums the rows. Such a column is the server's.
 */
function columnReads(rows: SliceRows, column: string, numeric: Numeric): boolean {
	if (numeric === "float") return true;
	const key = `${column}\u0000${numeric.scale}`;
	const known = rows.whole.get(key);
	if (known !== undefined) return known;
	const reads = rows.rows.every((row) => {
		const value = row[column] ?? null;
		return value === null || "value" in readExact(value, "decimal", numeric.scale);
	});
	rows.whole.set(key, reads);
	return reads;
}

/** A field of the slice as the local model reads it: its kind and collation, on its column. */
export function localDimension(def: DimensionDef, column: string): DimensionDef {
	const meta = def.label === undefined ? {} : { label: def.label };
	const hints = def.total === false ? { total: false as const } : {};
	if (def.kind === "string")
		return { kind: "string", column, collation: def.collation, ...meta, ...hints };
	if (def.kind === "number" && def.storage === "decimal")
		return { kind: def.kind, column, storage: def.storage, ...meta, ...hints };
	if (def.kind === "number" || def.kind === "boolean")
		return { kind: def.kind, column, ...meta, ...hints };
	if (def.kind === "expr" && def.type !== "string")
		return { kind: def.type, column, ...meta, ...hints };
	return { kind: "string", column, collation: "binary", ...meta, ...hints };
}

const exactAsText = (numeric: Numeric): Numeric =>
	numeric === "float" ? "float" : { scale: numeric.scale, stored: "decimal" };

/** A slice column as the local model reads it: its groups' values combined by its merge rule. */
function localMeasure(def: MeasureDef, column: string): MeasureDef {
	const meta = def.label === undefined ? {} : { label: def.label };
	if (def.kind === "count")
		return {
			kind: "sum",
			of: column,
			numeric: { scale: 0, stored: "decimal" },
			merge: "sum",
			...meta,
		};
	if (def.kind === "sum" || def.kind === "min" || def.kind === "max") {
		const shown = {
			...(def.unit === undefined ? {} : { unit: def.unit }),
			...(def.format === undefined ? {} : { format: def.format }),
		};
		return {
			kind: def.kind,
			of: column,
			numeric: exactAsText(def.numeric),
			merge: def.merge,
			...meta,
			...shown,
		};
	}
	throw new TypeError(`A ${def.kind} measure is not read from a slice.`);
}

/** The principal a local answer is read as: the slice was read under the viewer's access. */
const LOCAL = { channel: "user", viewer: { id: "local", tenant: {} } } as const;

type Local = { model: Model; query: WireQuery; counts: ReadonlySet<number> };

/** The slice's day and fields as the local model reads them, by name. */
function localDimensions(model: Model, slice: Slice): Record<string, DimensionDef> | undefined {
	const clock = parseMemberId(slice.clock)?.name ?? "";
	const dimensions: Record<string, DimensionDef> = {
		[clock]: { kind: "time", column: "t", storage: "epoch_ms" },
	};
	for (const [i, member] of slice.fields.entries()) {
		const name = parseMemberId(member)?.name;
		const def = resolveDimension(model, slice.source, member)?.dimension;
		if (name === undefined || def === undefined) return undefined;
		dimensions[name] = localDimension(def, `f${i}`);
	}
	return dimensions;
}

/** A tile's measure entry as the local model reads it: a slice column, or a ratio of two. */
type EntryRead = { column: string } | { ratio: MeasureDef };

/**
 * The local measure a tile's entry reads: the slice column of its measure (with the entry's own
 * filter), or a ratio of the columns of its two parts. None where the slice has no such column.
 */
function entryRead(
	model: Model,
	source: string,
	entry: WireQuery["measures"][number],
	column: (c: Column) => string | undefined,
): EntryRead | undefined {
	const def = resolveMeasure(model, source, entry.measure);
	if (def === undefined) return undefined;
	const own = entry.filter === undefined ? {} : { filter: entry.filter };
	if (def.kind !== "ratio") {
		const name = column({ measure: entry.measure, ...own });
		return name === undefined ? undefined : { column: name };
	}
	const numerator = column({ measure: `${source}.${def.numerator}`, ...own });
	const denominator = column({ measure: `${source}.${def.denominator}`, ...own });
	if (numerator === undefined || denominator === undefined) return undefined;
	const format = def.format === undefined ? {} : { format: def.format };
	return { ratio: { kind: "ratio", numerator, denominator, merge: "none", ...format } };
}

/**
 * A tile's query over a slice's rows: each measure entry read from its columns, with no filter
 * (the slice holds the tile's own, and the picks narrow its rows first), on a model of the slice
 * alone. Undefined where a measure entry reads a column the slice does not hold.
 */
function localOf(model: Model, rows: SliceRows, query: WireQuery): Local | undefined {
	const { source } = query;
	const { slice } = rows;
	const position = new Map(slice.columns.map((c, i) => [columnKey(c), i]));
	const dimensions = localDimensions(model, slice);
	if (dimensions === undefined) return undefined;
	const measures: Record<string, MeasureDef> = {};
	const column = (c: Column): string | undefined => {
		const at = position.get(columnKey(c));
		const def = resolveMeasure(model, source, c.measure);
		// A column whose groups do not combine to the digit is no slice's (`combines`).
		if (at === undefined || def === undefined || !combines(def)) return undefined;
		const read = measures[`c${at}`] ?? localMeasure(def, `c${at}`);
		const numeric = "numeric" in read ? read.numeric : "float";
		if (!columnReads(rows, `c${at}`, numeric)) return undefined;
		measures[`c${at}`] = read;
		return `c${at}`;
	};
	const counts = new Set<number>();
	const entries: WireQuery["measures"][number][] = [];
	for (const [i, entry] of query.measures.entries()) {
		const { filter: _filter, params: _params, ...kept } = entry;
		const read = entryRead(model, source, entry, column);
		if (read === undefined) return undefined;
		if (resolveMeasure(model, source, entry.measure)?.kind === "count") counts.add(i);
		const name = "column" in read ? read.column : `r${i}`;
		if ("ratio" in read) measures[name] = read.ratio;
		entries.push({ ...kept, measure: `${source}.${name}` });
	}
	const time = parseMemberId(slice.clock)?.name ?? "";
	const table = { table: "slice", in: "local", key: ["k"], time, policy: "all" } as const;
	const local: Model = { version: 1, sources: { [source]: { ...table, measures, dimensions } } };
	const { filters: _filters, params: _params, ...rest } = query;
	return { model: local, query: { ...rest, measures: entries }, counts };
}

/** Whether a tile's days are within the slice's, cut where the slice's are. */
function within(slice: Slice, query: WireQuery, now: Micros, calendar: Calendar): boolean {
	const days = daysRead(query, now, calendar);
	const from = parseTextTime(slice.range.from);
	const to = parseTextTime(slice.range.to);
	if (days === "range" || from === undefined || to === undefined) return false;
	// A range that ends inside a day ends where the slice does: a day row holds the whole day.
	const ends = startsDay(days.to, calendar) || days.to === to;
	return days.from >= from && days.to <= to && ends;
}

/** A count read back as one: whole units, as the host gave them, and 0 over no rows. */
function countsAsInt(
	answer: Answer,
	measures: number,
	calcs: number,
	counts: ReadonlySet<number>,
): Answer {
	const level = (rows: Cell[][]) =>
		rows.map((row) => {
			const start = row.length - measures - calcs;
			// A count of no rows is 0, where a sum of none is no value.
			return row.map((cell, i): Cell => {
				if (!counts.has(i - start)) return cell;
				if (cell === null) return { t: "int", v: "0" };
				return typeof cell === "object" ? { t: "int", v: cell.v } : cell;
			});
		});
	type Levels = { rows: Cell[][]; other?: Cell[][]; totals?: Cell[][]; segmentOther?: Cell[][] };
	const levels = (at: Levels): Levels => ({
		rows: level(at.rows),
		...(at.other === undefined ? {} : { other: level(at.other) }),
		...(at.totals === undefined ? {} : { totals: level(at.totals) }),
		...(at.segmentOther === undefined ? {} : { segmentOther: level(at.segmentOther) }),
	});
	const { compare, whole } = answer;
	return {
		...answer,
		...levels(answer),
		...(whole === undefined ? {} : { whole: { ...whole, ...levels(whole) } }),
		...(compare === undefined
			? {}
			: {
					compare: {
						...compare,
						...levels(compare),
						...(compare.whole === undefined
							? {}
							: { whole: { ...compare.whole, ...levels(compare.whole) } }),
					},
				}),
	};
}

/** The most pick sets a slice keeps narrowed rows for: the last few the viewer moved between. */
const KEPT_NARROWINGS = 4;

/** A filter's conjuncts: an `all` read as its parts, any other node as itself. */
const conjuncts = (filter: WireFilter): WireFilter[] =>
	"all" in filter ? filter.all.flatMap(conjuncts) : [filter];

/** The fields a filter reads, where the browser can read every one of them; else none. */
function heldFields(model: Model, source: string, filter: WireFilter): string[] | undefined {
	if ("all" in filter || "any" in filter) {
		const parts = "all" in filter ? filter.all : filter.any;
		const fields = parts.map((f) => heldFields(model, source, f));
		return fields.some((f) => f === undefined) ? undefined : fields.flatMap((f) => f ?? []);
	}
	if ("not" in filter) return heldFields(model, source, filter.not);
	if (!("member" in filter) || !("values" in filter)) return undefined;
	return holdable(model, source, filter.member) ? [filter.member] : undefined;
}

/**
 * A viewer's filter picks split by what a slice can hold: each condition over fields the browser
 * can read (`held`, with those `fields`), and the rest, which the server reads into the slice
 * itself (`base`). The same split at planning and at answering, from the model and picks alone.
 */
export function splitPicked(
	model: Model,
	source: string,
	picked: readonly WireFilter[],
): { held: WireFilter[]; fields: string[]; base: WireFilter[] } {
	const held: WireFilter[] = [];
	const fields = new Set<string>();
	const base: WireFilter[] = [];
	for (const part of picked.flatMap((f) => conjuncts(f))) {
		const read = heldFields(model, source, part);
		if (read === undefined) base.push(part);
		else {
			held.push(part);
			for (const f of read) fields.add(f);
		}
	}
	return { held, fields: [...fields], base };
}

/** A value leaf over a slice's rows: its verdict asked once per value (`evaluateLeaf`, as every engine). */
function leafTest(model: Model, slice: Slice, leaf: ValueLeaf): (row: Row) => boolean {
	const column = `f${slice.fields.indexOf(leaf.member)}`;
	const def = resolveDimension(model, slice.source, leaf.member)?.dimension;
	const collation = def?.kind === "string" && def.collation === "ci" ? "ci" : "binary";
	const seen = new Map<Primitive, boolean>();
	return (row) => {
		const value = row[column] ?? null;
		let hit = seen.get(value);
		if (hit === undefined) {
			hit = evaluateLeaf(value, leaf.op, leaf.values, collation);
			seen.set(value, hit);
		}
		return hit;
	};
}

/** A filter the slice holds (`splitPicked`), over its rows: AND, OR and NOT of value leaves. */
function rowTest(model: Model, slice: Slice, filter: WireFilter): (row: Row) => boolean {
	const of = (f: WireFilter) => rowTest(model, slice, f);
	if ("all" in filter) {
		const tests = filter.all.map(of);
		return (row) => tests.every((t) => t(row));
	}
	if ("any" in filter) {
		const tests = filter.any.map(of);
		return (row) => tests.some((t) => t(row));
	}
	if ("not" in filter) {
		const test = of(filter.not);
		return (row) => !test(row);
	}
	if ("values" in filter) return leafTest(model, slice, filter);
	throw new TypeError("A filter the slice holds is of values on its fields.");
}

/**
 * A slice's rows that pass every held filter, as one source: narrowed once for each set, and
 * read by every tile of the tab, so what reading a row costs (an exact value parsed, a day
 * placed) is paid once for all of them.
 */
function heldSource(model: Model, rows: SliceRows, held: readonly WireFilter[]): CustomSource {
	const key = canonical(held);
	const kept = rows.narrowed.get(key);
	if (kept !== undefined) return kept;
	const tests = held.map((f) => rowTest(model, rows.slice, f));
	const passed =
		held.length === 0 ? rows.rows : rows.rows.filter((row) => tests.every((t) => t(row)));
	if (rows.narrowed.size >= KEPT_NARROWINGS) {
		const oldest = rows.narrowed.keys().next().value;
		if (oldest !== undefined) rows.narrowed.delete(oldest);
	}
	const source = sharedReads(memorySource({ slice: passed }));
	rows.narrowed.set(key, source);
	return source;
}

/**
 * A source that answers each read once: the tiles of a tab ask many of the same reads of one
 * set of rows (a total, a day's groups), and every later ask of one is the first's answer. The
 * rows do not change, so neither does an answer.
 */
function sharedReads(source: CustomSource): CustomSource {
	const answered = new Map<string, ReturnType<CustomSource["answer"]>>();
	return {
		...source,
		answer: (request, context) => {
			const key = canonical(request);
			const known = answered.get(key) ?? source.answer(request, context);
			answered.set(key, known);
			return known;
		},
	};
}

/** The slice's columns that hold counts: summed over no rows, they read 0, as a count of none does. */
const countColumns = (model: Model, slice: Slice): ReadonlySet<string> =>
	new Set(
		slice.columns.flatMap((c, i) =>
			resolveMeasure(model, slice.source, c.measure)?.kind === "count" ? [`c${i}`] : [],
		),
	);

/** The one column an operand reads, where it reads one: a column, or one term of it. */
const columnRead = (of: ReadOperand): string | undefined => {
	if ("column" in of) return of.column;
	return "terms" in of && of.terms.length === 1 ? of.terms[0]?.column : undefined;
};

/**
 * A slice's rows as a source whose counts read 0 over no rows: a count is the sum of its column,
 * and a sum of none is no value, where a count of none is 0. An empty group reads 0 in a count's
 * column; and a read of no group (one row of the whole) that finds no row answers that one row,
 * its counts 0 and every other measure no value, as a read of rows does. So a formula over a
 * count of nothing reads 0, as the server's does.
 */
function countingSource(source: CustomSource, counts: ReadonlySet<string>): CustomSource {
	return {
		...source,
		answer: async (request, context) => {
			const rows = await source.answer(request, context);
			const at = (request.bucket === undefined ? 0 : 1) + request.dimensions.length;
			const zero = new Set(
				request.measures.flatMap((m, i) => {
					const column = m.kind === "sum" ? columnRead(m.of) : undefined;
					return column !== undefined && counts.has(column) ? [at + i] : [];
				}),
			);
			if (zero.size === 0) return rows;
			const whole = at === 0 && rows.length === 0;
			// A sum's own count of its values (read beside it where Other is the total less the
			// groups kept) says the 0 is a value; the count of rows read last says there are none.
			const values = (m: ReadMeasure) =>
				m.kind === "count" && m.of !== undefined && counts.has(columnRead(m.of) ?? "");
			const empty = request.measures.map((m, i): HostCell => {
				if (zero.has(i)) return "0";
				if (m.kind !== "count") return null;
				return values(m) ? 1 : 0;
			});
			const answered = whole ? [empty] : rows;
			return answered.map((row) =>
				row.map((cell, i) => (cell === null && zero.has(i) ? "0" : cell)),
			);
		},
	};
}

/**
 * Whether a tile reads the rows a slice holds: its source and clock, the filters the server read
 * the slice with (the tile's own and the picks' it cannot hold), and every field a held pick
 * reads. A field of the slice whose groups do not add up is one of the tile's own, and the tile
 * reads no whole over it: its groups are never summed here.
 */
function readsSlice(
	model: Model,
	slice: Slice,
	query: WireQuery,
	split: ReturnType<typeof splitPicked>,
): boolean {
	if (query.source !== slice.source || query.time?.dimension !== slice.clock) return false;
	const own = query.filters === undefined ? [] : [query.filters];
	const same =
		canonical(andOf([...own, ...split.base]) ?? null) === canonical(slice.filters ?? null);
	const dimensions = (query.dimensions ?? []).map((d) => d.member);
	const held = [...split.fields, ...dimensions].every((f) => slice.fields.includes(f));
	return same && held && addsUp(model, slice, query);
}

/** Whether a tile sums none of a slice's fields whose groups do not add up: each is its own, and it reads no whole. */
function addsUp(model: Model, slice: Slice, query: WireQuery): boolean {
	const dimensions = new Set((query.dimensions ?? []).map((d) => d.member));
	const overlapping = slice.fields.filter(
		(f) => resolveDimension(model, slice.source, f)?.dimension.total === false,
	);
	if (overlapping.length === 0) return true;
	return overlapping.every((f) => dimensions.has(f)) && !readsAWhole(query);
}

/**
 * A tile answered from a slice's rows. `query` is the tile composed without the viewer's filter
 * picks (`ComposedTile.unpicked`), `picked` the filters they add (`ComposedTile.picked`). The
 * picks' conditions the slice holds narrow its rows; the rest must be those it was read with.
 * Undefined where the slice cannot answer it: the server answers it then.
 */
export async function answerLocally(a: {
	model: Model;
	slice: SliceRows;
	query: WireQuery;
	picked: readonly WireFilter[];
	/** The instant the slice was read at: its rows are as of then, as a tile read then would be. */
	now: Moment;
	/** The most groups one answer returns, as the server's (`query.maxRows`). */
	maxRows?: number;
}): Promise<{ answer: Answer; range?: ResolvedRange } | undefined> {
	const { slice, calendar } = a.slice;
	const split = splitPicked(a.model, a.query.source, a.picked);
	if (groupsByRows(a.model, a.query) || !readsSlice(a.model, slice, a.query, split))
		return undefined;
	if (!within(slice, a.query, requestInstant(a.now), calendar)) return undefined;
	const local = localOf(a.model, a.slice, a.query);
	if (local === undefined) return undefined;
	const cap = a.maxRows === undefined ? {} : { maxRows: a.maxRows };
	const input = {
		model: local.model,
		query: local.query,
		principal: LOCAL,
		now: a.now,
		calendar,
		...cap,
	};
	const context = { signal: new AbortController().signal, deadline: Number.POSITIVE_INFINITY };
	const held = heldSource(a.model, a.slice, split.held);
	const rows = countingSource(held, countColumns(a.model, slice));
	const ran = await readQuery(input, customReader(rows, context));
	const calcs = local.query.calc?.length ?? 0;
	const answer = countsAsInt(ran.answer, local.query.measures.length, calcs, local.counts);
	return { answer, ...(ran.range === undefined ? {} : { range: ran.range }) };
}
