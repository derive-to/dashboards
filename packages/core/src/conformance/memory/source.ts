// The reference custom source: the grouped read and records over rows in memory, in plain
// group-by and filter code, from the request alone. It is how the library proves the custom
// path (its answers equal the oracle's) and a working start for a host's own data layer.

import type {
	CustomSource,
	GroupedRead,
	HostCell,
	ReadField,
	ReadOrder,
	RecordsRead,
} from "../../engine/custom/request";
import { parseExact } from "../../exact/decimal";
import type { Calendar } from "../../query/types";
import { bucketLabel, bucketStart, nextBucketStart } from "../../time/bucket";
import { formatTextTime, type Micros, parseTextTime } from "../../time/instant";
import type { Primitive } from "../../types/primitives";
import { canonical } from "../../value/canonical";
import { fold } from "../../value/casefold";
import { compareValues } from "../../value/compare";
import { aggregate } from "./aggregate";
import { columnOf, fieldValue, holds, instant, isCi, type Row, type Store, storeOf } from "./rows";

/** A field's value as a group key: folded when it compares without case. */
function keyValue(store: Store, row: Row, field: ReadField): Primitive {
	return groupKey(fieldValue(store, row, field), field);
}

const groupKey = (value: Primitive, field: ReadField) => {
	return isCi(field) && typeof value === "string" ? fold(value) : value;
};

/** The smaller of two values by code point, null last. */
function least(a: Primitive, b: Primitive): Primitive {
	if (a === null) return b;
	if (b === null) return a;
	return (compareValues(a, b) ?? 0) <= 0 ? a : b;
}

type Group = { bucket: Primitive; key: Primitive[]; shown: Primitive[]; rows: Row[] };

/**
 * Each row's bucket label, by the calendar's exact boundaries. Rows hold few distinct instants
 * (a day each, in a slice) and often come in order: the last bucket answers the next row, and
 * each instant is placed once.
 */
function bucketsOf(store: Store, bucket: GroupedRead["bucket"]): (row: Row) => Primitive {
	if (bucket === undefined) return () => null;
	const { grain, time } = bucket;
	const { calendar } = store;
	let last: { start: Micros; end: Micros; label: string } | undefined;
	const placed = new Map<Micros, string>();
	return (row) => {
		const at = instant(store, row, time);
		if (at === null) return null;
		if (last !== undefined && at >= last.start && at < last.end) return last.label;
		const known = placed.get(at);
		if (known !== undefined) return known;
		const start = bucketStart(at, grain, calendar);
		const end = nextBucketStart(start, grain, calendar);
		const label = bucketLabel(at, grain, calendar);
		last = { start, end, label };
		placed.set(at, label);
		return label;
	};
}

/** One value in a group's identity: its type and its text's length before the text, so no text can stand for two. */
const idPart = (v: Primitive) => {
	if (v === null) return "n";
	const text = String(v);
	return `${typeof v}:${String(text.length)}:${text}`;
};

/** A group's identity: its bucket and key values, each with its type, so 1 and "1" differ. */
function groupId(bucket: Primitive, key: readonly Primitive[]): string {
	let id = idPart(bucket);
	for (const v of key) id += idPart(v);
	return id;
}

function groupsOf(store: Store, rows: readonly Row[], request: GroupedRead): Group[] {
	const groups = new Map<string, Group>();
	const bucketFor = bucketsOf(store, request.bucket);
	for (const row of rows) {
		const bucket = bucketFor(row);
		const shown = request.dimensions.map((f) => fieldValue(store, row, f));
		const key = request.dimensions.map((f, i) => groupKey(shown[i] ?? null, f));
		const id = groupId(bucket, key);
		const seen = groups.get(id);
		if (seen === undefined) groups.set(id, { bucket, key, shown, rows: [row] });
		else {
			seen.rows.push(row);
			for (const [i, value] of seen.shown.entries()) seen.shown[i] = least(value, shown[i] ?? null);
		}
	}
	return [...groups.values()];
}

/** The scale every exact value is ranked at: more digits than any declared measure keeps. */
const RANK_SCALE = 30;

/** A cell to rank by: a count or an exact value as whole units at one scale, never a float. */
function rankValue(cell: HostCell): Primitive | bigint {
	if (cell === null || typeof cell !== "object") return cell;
	return parseExact(cell.v, RANK_SCALE) ?? null;
}

type Ranked = Group & { cells: HostCell[] };

/** Two values to rank by: exact units as whole numbers, anything else as the oracle compares it. */
function compared(x: Primitive | bigint, y: Primitive | bigint): number {
	if (typeof x === "bigint" && typeof y === "bigint") return Number(x > y) - Number(x < y);
	const plain = (v: Primitive | bigint) => (typeof v === "bigint" ? Number(v) : v);
	return compareValues(plain(x), plain(y)) ?? 0;
}

/** Two values in a direction, nulls last either way. */
function ordered(x: Primitive | bigint, y: Primitive | bigint, dir: "asc" | "desc"): number {
	if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
	return dir === "asc" ? compared(x, y) : -compared(x, y);
}

/** What a group ranks by for one order entry: its key's part, or a measure's value. */
const rankedBy = (g: Ranked, order: ReadOrder): Primitive | bigint =>
	"dimension" in order.by
		? (g.key[order.by.dimension] ?? null)
		: rankValue(g.cells[order.by.measure] ?? null);

/** Whether a row's restricted fields form one of the request's tuples (or none, negated). */
function restricted(store: Store, row: Row, request: GroupedRead): boolean {
	const { restrict } = request;
	if (restrict === undefined) return true;
	let tuples = store.tuples.get(restrict);
	if (tuples === undefined) {
		tuples = new Set(restrict.keys.map((k) => canonical(k)));
		store.tuples.set(restrict, tuples);
	}
	const hit = tuples.has(canonical(restrict.fields.map((f) => keyValue(store, row, f))));
	return restrict.negate ? !hit : hit;
}

/** The grouped read over every table's rows. */
function answerFrom(store: Store, request: GroupedRead): HostCell[][] {
	const { tables } = store;
	const rows = (tables[request.source.table ?? request.source.name] ?? []).filter(
		(row) => holds(store, row, request.where) && restricted(store, row, request),
	);
	const ranked = groupsOf(store, rows, request).map((g) => ({
		...g,
		cells: request.measures.map((m) => aggregate(store, g.rows, m)),
	}));
	const order = request.order ?? [];
	const sorted = ranked.toSorted((a, b) =>
		order.reduce((c, o) => c || ordered(rankedBy(a, o), rankedBy(b, o), o.dir), 0),
	);
	return sorted
		.slice(0, request.limit ?? sorted.length)
		.map((g) => [...(request.bucket === undefined ? [] : [g.bucket]), ...g.shown, ...g.cells]);
}

/** A records place's value as answered: an instant as ISO text, anything else as it is. */
const shown = (field: ReadField | undefined, v: Primitive | bigint): Primitive =>
	typeof v === "bigint" ? (field?.value.kind === "time" ? formatTextTime(v) : String(v)) : v;

/** A place as given back in `after`, its instants read again as exact instants to compare. */
const placeOf = (request: RecordsRead, after: readonly Primitive[]): (Primitive | bigint)[] =>
	after.map((v, i) =>
		request.order[i]?.field.value.kind === "time" && typeof v === "string"
			? (parseTextTime(v) ?? null)
			: v,
	);

/** Records over every table's rows: ordered, then by key, then from the place after `after`. */
function recordsFrom(store: Store, request: RecordsRead): HostCell[][] {
	const { tables } = store;
	const value = (row: Row, field: ReadField): Primitive | bigint => {
		if (field.value.kind !== "time") return fieldValue(store, row, field);
		return instant(store, row, { column: field.value.column, storage: field.value.storage });
	};
	const place = (row: Row): (Primitive | bigint)[] => [
		...request.order.map((o) => value(row, o.field)),
		...request.key.map((k) => columnOf(row, k)),
	];
	const dirs = [...request.order.map((o) => o.dir), ...request.key.map(() => "asc" as const)];
	const compare = (a: readonly (Primitive | bigint)[], b: readonly (Primitive | bigint)[]) =>
		dirs.reduce((c, dir, i) => c || ordered(a[i] ?? null, b[i] ?? null, dir), 0);
	const after = request.after === undefined ? undefined : placeOf(request, request.after);
	const rows = (tables[request.source.table ?? request.source.name] ?? [])
		.filter((row) => holds(store, row, request.where))
		.map((row) => ({ row, at: place(row) }))
		.filter((r) => after === undefined || compare(r.at, after) > 0);
	const sorted = rows.toSorted((a, b) => compare(a.at, b.at));
	return sorted
		.slice(0, request.limit)
		.map(({ row, at }) => [
			...request.columns.map((f) => shown(f, value(row, f))),
			...at.map((v, i) => shown(request.order[i]?.field, v)),
		]);
}

/** A custom source over rows in memory, by table name: the reference grouped read. */
export function memorySource(tables: Store["tables"]): CustomSource {
	// One store for each calendar, kept with this source: what a store reads once (a stored
	// exact value, a filter's verdict on a value) is read once for every request it answers.
	// Each cache is keyed by the object it is about, so a request never reads another's.
	const stores = new Map<string, Store>();
	const storeFor = (calendar: Calendar) => {
		const key = canonical(calendar);
		const known = stores.get(key) ?? storeOf(tables, calendar);
		stores.set(key, known);
		return known;
	};
	return {
		kind: "custom",
		answer: (request) => Promise.resolve(answerFrom(storeFor(request.calendar), request)),
		records: (request) => Promise.resolve(recordsFrom(storeFor(request.calendar), request)),
	};
}
