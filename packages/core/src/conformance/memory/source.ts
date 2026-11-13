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
import { bucketLabel } from "../../time/bucket";
import { formatTextTime } from "../../time/instant";
import type { Primitive } from "../../types/primitives";
import { canonical } from "../../value/canonical";
import { fold } from "../../value/casefold";
import { compareValues } from "../../value/compare";
import { aggregate } from "./aggregate";
import { fieldValue, holds, instant, isCi, type Row, type Store } from "./rows";

/** A field's value as a group key: folded when it compares without case. */
function keyValue(store: Store, row: Row, field: ReadField): Primitive {
	const v = fieldValue(store, row, field);
	return isCi(field) && typeof v === "string" ? fold(v) : v;
}

/** The smaller of two values by code point, null last. */
function least(a: Primitive, b: Primitive): Primitive {
	if (a === null) return b;
	if (b === null) return a;
	return (compareValues(a, b) ?? 0) <= 0 ? a : b;
}

type Group = { bucket: Primitive; key: Primitive[]; shown: Primitive[]; rows: Row[] };

function bucketOf(store: Store, row: Row, request: GroupedRead): Primitive {
	const { bucket } = request;
	if (bucket === undefined) return null;
	const at = instant(store, row, bucket.time);
	return at === null ? null : bucketLabel(at, bucket.grain, request.calendar);
}

function groupsOf(store: Store, rows: readonly Row[], request: GroupedRead): Group[] {
	const groups = new Map<string, Group>();
	for (const row of rows) {
		const bucket = bucketOf(store, row, request);
		const key = request.dimensions.map((f) => keyValue(store, row, f));
		const shown = request.dimensions.map((f) => fieldValue(store, row, f));
		const id = canonical([bucket, ...key]);
		const seen = groups.get(id);
		if (seen === undefined) groups.set(id, { bucket, key, shown, rows: [row] });
		else
			groups.set(id, {
				...seen,
				shown: seen.shown.map((v, i) => least(v, shown[i] ?? null)),
				rows: [...seen.rows, row],
			});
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
	const tuple = canonical(restrict.fields.map((f) => keyValue(store, row, f)));
	const hit = restrict.keys.some((k) => canonical(k) === tuple);
	return restrict.negate ? !hit : hit;
}

/** The grouped read over every table's rows. */
function answerFrom(tables: Store["tables"], request: GroupedRead): HostCell[][] {
	const store: Store = { tables, calendar: request.calendar };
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

/** Records over every table's rows: ordered, then by key, then paged. */
function recordsFrom(tables: Store["tables"], request: RecordsRead): HostCell[][] {
	const store: Store = { tables, calendar: request.calendar };
	const value = (row: Row, field: ReadField): Primitive => {
		if (field.value.kind !== "time") return fieldValue(store, row, field);
		return instant(store, row, { column: field.value.column, storage: field.value.storage });
	};
	const rows = (tables[request.source.table ?? request.source.name] ?? []).filter((row) =>
		holds(store, row, request.where),
	);
	const sorted = rows.toSorted(
		(a, b) =>
			request.order.reduce(
				(c, o) => c || ordered(value(a, o.field), value(b, o.field), o.dir),
				0,
			) || request.key.reduce((c, k) => c || ordered(a[k] ?? null, b[k] ?? null, "asc"), 0),
	);
	return sorted.slice(request.offset, request.offset + request.limit).map((row) =>
		request.columns.map((f) => {
			const v = value(row, f);
			return f.value.kind === "time" && typeof v === "number" ? formatTextTime(v) : v;
		}),
	);
}

/** A custom source over rows in memory, by table name: the reference grouped read. */
export function memorySource(tables: Store["tables"]): CustomSource {
	return {
		kind: "custom",
		answer: (request) => Promise.resolve(answerFrom(tables, request)),
		records: (request) => Promise.resolve(recordsFrom(tables, request)),
	};
}
