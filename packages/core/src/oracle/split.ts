import type { Cell } from "../query/types";
import { comparator, compareKeys, type Group, type Key } from "../result/order";
import { canonical } from "../value/canonical";
import { type OracleInput, type SourceRow, sourceOf } from "./data";
import { groupValue } from "./groups";
import { levels } from "./levels";
import { fillBuckets } from "./time-axis";
import { bucketOf } from "./time-value";
import { type Around, type ValueCtx, valueCells } from "./values";

/** One query's rows and how they group, for the oracle's levels. */
export function perBucket(pass: Pass, rows: readonly SourceRow[], previous: boolean): Cell[][] {
	const { ctx, input } = pass;
	const grain = input.query.time?.grain !== undefined;
	const groups = levels(
		rows,
		(row) => [bucketOf(input, row)],
		(rs, key) =>
			valueCells(ctx, rs, {
				...totalsOf(pass, key?.[0] ?? null),
				...(previous ? wholePrevious(pass) : {}),
			}),
	);
	return groups.rows.map((g) => [...(grain ? g.key : []), ...g.value]);
}

export type Pass = {
	input: OracleInput;
	ctx: ValueCtx;
	rows: SourceRow[];
	dimsKey: (row: SourceRow) => Key;
	/** The fact rows of the comparison period, when a calc reads them. */
	previous?: SourceRow[];
	/** The rows totals and `total` refs read: the uncut query's, under dimension cuts. */
	whole: { rows: SourceRow[]; previous?: SourceRow[] };
};

/** Every row of one time bucket; without a grain, every row. */
function inBucket(pass: Pass, bucket: Key[number]): SourceRow[] {
	const { rows } = pass.whole;
	if (pass.input.query.time?.grain === undefined) return rows;
	return rows.filter((row) => bucketOf(pass.input, row) === bucket);
}

/** The range's rows and the bucket's, for `total` and `bucket` refs. */
function totalsOf(pass: Pass, bucket: Key[number]): Around {
	return { total: pass.whole.rows, bucket: inBucket(pass, bucket) };
}

/** Every row of the comparison period, for a total's previous refs. */
function wholePrevious(pass: Pass): Around {
	const rows = pass.whole.previous;
	return rows === undefined || rows.length === 0 ? {} : { previous: rows };
}

/** A group's rows in the comparison period; none is no row to read. */
function previousOf(pass: Pass, key: Key): Around {
	if (pass.previous === undefined) return {};
	const id = canonical(key);
	const rows = pass.previous.filter((row) => canonical(pass.dimsKey(row)) === id);
	return rows.length === 0 ? {} : { previous: rows };
}

/** The kept groups split by bucket, in bucket order then rank, with empty buckets filled. */
function timeGroups(pass: Pass, keptRows: readonly SourceRow[], ranked: readonly Group<Cell[]>[]) {
	const { input, ctx, dimsKey } = pass;
	const byTime = comparator(input.query, 1);
	const split = levels(
		keptRows,
		(row) => [bucketOf(input, row), ...dimsKey(row)],
		(rs, key) => valueCells(ctx, rs, totalsOf(pass, key?.[0] ?? null)),
	);
	const sorted = split.rows.toSorted(
		(a, b) => compareKeys(a.key.slice(0, 1), b.key.slice(0, 1)) || byTime(a, b),
	);
	const dims = (input.query.dimensions ?? []).length === 0 ? [[]] : ranked.map((g) => g.key);
	return fillBuckets(input, sorted, dims);
}

/** The rows of the answer: one ungrouped row, the kept groups, or those split by bucket. */
export function groupsOf(
	pass: Pass,
	ranked: readonly Group<Cell[]>[],
	isKept: (row: SourceRow) => boolean,
	values: (rows: readonly SourceRow[]) => Cell[],
): readonly Group<Cell[]>[] {
	const { query } = pass.input;
	if (query.time?.grain !== undefined)
		return timeGroups(
			pass,
			pass.rows.filter((row) => isKept(row)),
			ranked,
		);
	return (query.dimensions ?? []).length === 0 ? [{ key: [], value: values(pass.rows) }] : ranked;
}

/** Fact rows, and the comparison period's when a formula reads them. */
export type Read = { rows: SourceRow[]; previous?: SourceRow[] };

export function passOf(input: OracleInput, own: Read, whole: Read = own): Pass {
	const { query } = input;
	const dimsKey = (row: SourceRow): Key =>
		(query.dimensions ?? []).map((d) => groupValue(input, row, d.member));
	return {
		input,
		ctx: { input, source: sourceOf(input.model, query.source) },
		rows: own.rows,
		dimsKey,
		...(own.previous === undefined ? {} : { previous: own.previous }),
		whole,
	};
}

/** A group's values over the whole range: a share is of every row, a change of its own period. */
export function rankValues(pass: Pass): (rows: readonly SourceRow[], key?: Key) => Cell[] {
	return (rs, key) =>
		valueCells(pass.ctx, rs, {
			total: pass.whole.rows,
			bucket: pass.whole.rows,
			...previousOf(pass, key ?? []),
		});
}
