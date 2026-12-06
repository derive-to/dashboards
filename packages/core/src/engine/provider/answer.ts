import type { Cell, WireQuery } from "../../query/types";
import { type CalcRefs, valueRow } from "../../result/calc";
import type { Key } from "../../result/order";
import type { Primitive } from "../../types/primitives";
import { canonical } from "../../value/canonical";
import { type FillCtx, fill, rank, sortSplit } from "../shape";
import type { Answer } from "../types";
import type { Levels, Read, Row } from "./decode";

const grained = (query: WireQuery) => query.time?.grain !== undefined;

/**
 * The measures over every row of a period: its `whole`, else, without a grain, its one total,
 * else, without a dimension either, its one row.
 */
function wholeCells(query: WireQuery, levels: Levels): readonly Cell[] | undefined {
	if (levels.whole !== undefined) return levels.whole;
	if (grained(query)) return undefined;
	const alone = (query.dimensions ?? []).length === 0 ? levels.rows[0] : undefined;
	return (levels.totals?.[0] ?? alone)?.cells;
}

/** What a period's formulas read around a row: the whole, each bucket's total, the period before. */
type Around = {
	whole?: readonly Cell[];
	byBucket: ReadonlyMap<string, readonly Cell[]>;
	/** Each group's cells in the comparison period, by key; read only without a grain. */
	before: ReadonlyMap<string, readonly Cell[]>;
	beforeWhole?: readonly Cell[];
};

const bucketId = (bucket: Primitive) => canonical([bucket]);

function aroundOf(query: WireQuery, now: Levels, before: Levels | undefined): Around {
	const whole = wholeCells(query, now);
	const beforeWhole = before === undefined ? undefined : wholeCells(query, before);
	const byKey = grained(query) ? [] : (before?.rows ?? []);
	return {
		...(whole === undefined ? {} : { whole }),
		byBucket: new Map((now.totals ?? []).map((t) => [bucketId(t.bucket), t.cells])),
		before: new Map(byKey.map((r) => [canonical(r.key), r.cells])),
		...(beforeWhole === undefined ? {} : { beforeWhole }),
	};
}

/** The totals a row of `bucket` reads: the range's, and its bucket's (the range's without a grain). */
function totalsAt(query: WireQuery, around: Around, bucket: Primitive): CalcRefs {
	const own = grained(query) ? around.byBucket.get(bucketId(bucket)) : around.whole;
	return {
		...(around.whole === undefined ? {} : { total: around.whole }),
		...(own === undefined ? {} : { bucket: own }),
	};
}

/** A group's values: its measures, then its calcs, reading the totals and its own row before. */
function groupValues(query: WireQuery, around: Around, row: Row): Cell[] {
	const previous = around.before.get(canonical(row.key));
	return valueRow(query, row.cells, {
		...totalsAt(query, around, row.bucket),
		...(previous === undefined ? {} : { previous }),
	});
}

/** A level of one row per bucket (totals, Other), as the answer carries it. */
function flatRows(query: WireQuery, rows: readonly Row[], refs: (row: Row) => CalcRefs): Cell[][] {
	return rows.map((row) => [
		...(grained(query) ? [row.bucket] : []),
		...valueRow(query, row.cells, refs(row)),
	]);
}

/** Each distinct key of the rows, in the order first met: the groups, ranked as the provider ranked them. */
function keysOf(rows: readonly Row[]): Key[] {
	const seen = new Map<string, Key>();
	for (const row of rows) if (!seen.has(canonical(row.key))) seen.set(canonical(row.key), row.key);
	return [...seen.values()];
}

/** The rows of one period, each its bucket, key and values; with `fill: "zero"`, every bucket of the range. */
function groupRows(ctx: FillCtx, around: Around, rows: readonly Row[]): Cell[][] {
	const { query } = ctx;
	const lead = grained(query) ? 1 : 0;
	const groups = rows.map((row) => ({
		key: [...(lead === 1 ? [row.bucket] : []), ...row.key],
		value: groupValues(query, around, row),
	}));
	const dims = (query.dimensions ?? []).length === 0 ? [[]] : keysOf(rows);
	return fill(ctx, groups, dims).map((g) => [...g.key, ...g.value]);
}

/** One period as the answer carries it: its rows, its totals and its Other. */
function periodOf(ctx: FillCtx, now: Levels, before?: Levels) {
	const { query } = ctx;
	const around = aroundOf(query, now, before);
	const previous = around.beforeWhole === undefined ? {} : { previous: around.beforeWhole };
	// Totals read only for a formula are not the answer's; an Other with no rows is no Other.
	const totals = query.total === true &&
		now.totals && {
			totals: flatRows(query, now.totals, (r) => ({
				...totalsAt(query, around, r.bucket),
				...previous,
			})),
		};
	const other = now.other !== undefined &&
		now.other.length > 0 && {
			other: flatRows(query, now.other, (r) => totalsAt(query, around, r.bucket)),
		};
	return { rows: groupRows(ctx, around, now.rows), ...totals, ...other };
}

/** Rows cut to the groups `kept` has, by their dimension cells. */
function cutTo(query: WireQuery, rows: Cell[][], kept: readonly Cell[][]): Cell[][] {
	const lead = grained(query) ? 1 : 0;
	const width = (query.dimensions ?? []).length;
	const dims = (row: readonly Cell[]) => canonical(row.slice(lead, lead + width));
	const keys = new Set(kept.map((row) => dims(row)));
	return rows.filter((row) => keys.has(dims(row)));
}

/** A key cell as its value: an exact number's text. */
const primitiveOf = (cell: Cell): Primitive =>
	cell !== null && typeof cell === "object" ? cell.v : cell;

/**
 * An answer of every group ranked by the query's order and cut to its limit: the order a
 * provider cannot apply, as it names a calculation the library works out. Groups rank within
 * each bucket with a grain, ties by key; the comparison period keeps the groups kept.
 */
export function rankAnswer(query: WireQuery, answer: Answer): Answer {
	if (answer.unreadable === true) return answer;
	const lead = grained(query) ? 1 : 0;
	const width = lead + (query.dimensions ?? []).length;
	const groups = answer.rows.map((row) => ({
		key: row.slice(0, width).map((cell) => primitiveOf(cell)),
		value: row.slice(width),
		row,
	}));
	const ranked = lead === 1 ? sortSplit(query, groups) : rank(query, groups);
	const limit = query.limit ?? ranked.length;
	const rows = ranked.slice(0, limit).map((g) => g.row);
	const cut = ranked.length > limit ? { truncated: true as const } : {};
	const { compare } = answer;
	return {
		...answer,
		rows,
		...cut,
		...(compare === undefined
			? {}
			: { compare: { ...compare, rows: cutTo(query, compare.rows, rows) } }),
	};
}

/**
 * A provider's levels as the engine's answer: every row's calcs worked out by the library from
 * the levels read, empty buckets filled when the query asks, the comparison period cut to the
 * groups the period asked has, and the rows cut at the row cap.
 */
export function answerOf(
	ctx: FillCtx & { maxRows: number },
	read: Read,
	compare: { range: { from: string; to: string }; span: FillCtx["span"] } | undefined,
): Answer {
	const { query, maxRows } = ctx;
	const { rows, ...levels } = periodOf(ctx, read.now, read.before);
	const cut = rows.length > maxRows ? { truncated: true as const } : {};
	const main: Answer = { rows: rows.slice(0, maxRows), ...levels, ...cut };
	if (read.before === undefined || compare === undefined) return main;
	const then = periodOf({ ...ctx, span: compare.span }, read.before);
	const { other: _other, ...before } = then;
	const { range } = compare;
	return { ...main, compare: { ...before, rows: cutTo(query, before.rows, main.rows), range } };
}
