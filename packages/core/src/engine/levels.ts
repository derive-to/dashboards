import type { Cell } from "../query/types";
import { readsTotal } from "../result/calc";
import type { Key } from "../result/order";
import { canonical } from "../value/canonical";
import { otherOf, restriction } from "./other";
import { type Groups, type Ranked, ranked, rankOrder, readGroups, readSeries } from "./rank";
import { both, levelRows, type Pass } from "./reader";
import { bucketRefs, type Refs, refsOf, totalRefs } from "./refs";
import { type Decoded, fill, perBucketRows, sortSplit, withCalcs } from "./shape";
import type { Answer } from "./types";

export type { Pass };

type Totals = { refs: Refs; own?: Decoded } & Pick<Answer, "totals">;

/** The refs and, when the query returns them, the totals, from the per-bucket total rows. */
async function totalsFrom(pass: Pass, rows: readonly Decoded[]): Promise<Totals> {
	const { query } = pass;
	const whole = pass.whole ?? pass;
	const refs = await refsOf(whole, rows);
	// This query's own total, when the rows read are it: one row, without a grain.
	const [first] = rows;
	const own = pass.whole === undefined && query.time?.grain === undefined ? first : undefined;
	const mine = own === undefined ? {} : { own };
	if (query.total !== true) return { refs, ...mine };
	return { refs, ...mine, totals: perBucketRows(query, rows, (b) => bucketRefs(refs, b, true)) };
}

/** Whether Other is the query's total less the kept groups (`otherOf`): no grain, every measure adds up. */
const otherByLess = ({ query, reads }: Pass): boolean =>
	query.other === true &&
	query.limit !== undefined &&
	query.time?.grain === undefined &&
	reads.lessKept !== undefined;

const TOTAL = { bucket: true, keys: false, nonEmpty: true } as const;

/**
 * The per-bucket totals, read when the query returns them or a formula reads them: from the
 * uncut query's rows when the dimensions have cuts. When Other is the total less the kept
 * groups, this query's own total too, so it is read beside the groups, not after them.
 */
async function totalsOf(pass: Pass): Promise<Totals> {
	const whole = pass.whole ?? pass;
	const wanted = pass.query.total === true || readsTotal(pass.query);
	// Asked first, so it is the read that counts NaN in every row (`customReader`).
	const alone =
		otherByLess(pass) && !(wanted && pass.whole === undefined) ? levelRows(pass, TOTAL) : undefined;
	const rows = wanted ? await levelRows(whole, TOTAL) : [];
	const totals = await totalsFrom(pass, rows);
	const [own] = (await alone) ?? [];
	return own === undefined ? totals : { ...totals, own };
}

/**
 * Whether the total is read beside the groups, as windows over them: a grouped query without a
 * grain or cuts whose measures all merge over groups (no distinct count or percentile), and
 * which returns its total, has a formula that reads it, or has an Other that is the total less
 * the kept groups (`otherOf`). One statement then reads both.
 */
const totalsInGroups = (pass: Pass): boolean => {
	const { query } = pass;
	return (
		pass.whole === undefined &&
		query.time?.grain === undefined &&
		pass.reads.windowTotals &&
		(query.total === true || readsTotal(query) || otherByLess(pass))
	);
};

/** The rows by bucket of the kept groups: of those read with the groups, or read now. */
function keptByBucket(pass: Pass, r: Ranked, series: Decoded[] | undefined): Promise<Decoded[]> {
	if (series === undefined)
		return levelRows(pass, { bucket: true, keys: true, ...restriction(pass, r, false) });
	const kept = new Set(r.kept.map((g) => canonical(g.key)));
	return Promise.resolve(series.filter((d) => kept.has(canonical(d.key))));
}

async function timeRows(
	pass: Pass,
	r: Ranked,
	refs: Refs,
	series: Decoded[] | undefined,
): Promise<Cell[][]> {
	const { query } = pass;
	const split = await keptByBucket(pass, r, series);
	const groups = split.map((d) => ({
		key: [d.bucket, ...d.key],
		value: withCalcs(query, d.cells, totalRefs(refs, d.bucket)),
	}));
	const dims = (query.dimensions ?? []).length === 0 ? [[]] : r.kept.map((g) => g.key);
	const ctx = {
		maxRows: pass.input.maxRows,
		model: pass.input.model,
		query,
		span: pass.span,
		calendar: pass.input.calendar,
	};
	return fill(ctx, sortSplit(query, groups), dims).map((g) => [
		g.key[0] ?? null,
		...r.relabel(g.key.slice(1)),
		...g.value,
	]);
}

const NOT_RANKED: Ranked = { kept: [], dropped: false, truncated: false, relabel: () => [] };

/** An answer, and for a grouped query, the key of each group it keeps (`Pass.within`). */
export type Answered = { answer: Answer; groups?: readonly Key[] };

/**
 * Every level of one query, each computed by the database: totals, the rows, then Other. A
 * decimal column holding NaN in any row is refused by the first level that reads every row.
 */
export async function answered(pass: Pass): Promise<Answered> {
	const { query } = pass;
	const grouped = (query.dimensions ?? []).length > 0;
	if (grouped) {
		const combined = await partitioned(pass);
		if (combined !== undefined) return combined;
	}
	if (grouped && totalsInGroups(pass)) {
		const read = await readGroups(pass, true);
		const { refs, own, ...totals } = await totalsFrom(
			pass,
			read.total === undefined ? [] : [read.total],
		);
		const { answer, groups } = await groupedRows(pass, { groups: read }, refs, own);
		return { answer: { ...answer, ...totals }, groups };
	}
	const [{ refs, own, ...totals }, read] = await both(
		pass.concurrent,
		() => totalsOf(pass),
		() => rowsRead(pass, grouped),
	);
	if (read.only !== undefined)
		return { answer: { rows: [onlyRow(pass, refs, read.only)], ...totals } };
	const { answer, groups } = await groupedRows(pass, read, refs, own);
	return { answer: { ...answer, ...totals }, ...(grouped ? { groups } : {}) };
}

/** A limited, uncut breakdown whose ranking, Other and total cover the same population. */
function partitionLimit({ query, whole, within, input }: Pass) {
	if (whole !== undefined || within !== undefined || query.time?.grain !== undefined) return;
	const capped = query.limit !== undefined && query.limit <= (input.maxRows ?? Infinity);
	return query.total === true && query.other === true && capped ? query.limit : undefined;
}

async function partitioned(pass: Pass): Promise<Answered | undefined> {
	const { query, reads } = pass;
	const limit = partitionLimit(pass);
	if (reads.partition === undefined || limit === undefined) return;
	const order = rankOrder(pass);
	if (order === undefined) return;
	const parts = await reads.partition(order, limit);
	const { refs, totals } = await totalsFrom(pass, parts.total === undefined ? [] : [parts.total]);
	const r = await ranked(pass, refs, { groups: parts.rows, order });
	const other =
		parts.other === undefined
			? {}
			: { other: perBucketRows(query, [parts.other], (b) => bucketRefs(refs, b, false)) };
	return {
		answer: { rows: keptRows(r), ...(totals === undefined ? {} : { totals }), ...other },
		groups: r.kept.map((g) => g.key),
	};
}

type RowsRead = { groups?: Groups; series?: Decoded[]; only?: Decoded[] };

/**
 * The read besides the totals: the groups (of a time series, with its rows by bucket, when
 * every measure merges), the one row of a query with neither, or nothing yet.
 */
async function rowsRead(pass: Pass, grouped: boolean): Promise<RowsRead> {
	const grain = pass.query.time?.grain !== undefined;
	if (grouped && grain && pass.reads.windowTotals) {
		const { read, rows } = await readSeries(pass);
		return { groups: read, series: rows };
	}
	if (grouped) return { groups: await readGroups(pass, false) };
	if (pass.query.time?.grain !== undefined) return {};
	return { only: await levelRows(pass, { bucket: false, keys: false }) };
}

/** The one row of a query with no dimension and no grain. */
function onlyRow(pass: Pass, refs: Refs, [only]: readonly Decoded[]): Cell[] {
	const cells = only?.cells ?? [];
	const previous = refs.previousWhole === undefined ? {} : { previous: refs.previousWhole };
	// The total is the uncut query's when there is one: Other of a dimension's own limit.
	const total = refs.whole ?? cells;
	return withCalcs(pass.query, cells, { total, bucket: total, ...previous });
}

/** The rows of a grouped or time-split query, and Other; cut at the row cap. */
async function groupedRows(
	pass: Pass,
	read: Pick<RowsRead, "groups" | "series">,
	refs: Refs,
	own: Decoded | undefined,
): Promise<Answered & { groups: readonly Key[] }> {
	const r = read.groups === undefined ? NOT_RANKED : await ranked(pass, refs, read.groups);
	const [other, rows] = await both(
		pass.concurrent,
		() => otherOf(pass, r, refs, own),
		() =>
			pass.query.time?.grain === undefined ? keptRows(r) : timeRows(pass, r, refs, read.series),
	);
	const cap = pass.input.maxRows ?? Infinity;
	const truncated = r.truncated || rows.length > cap;
	const answer = { rows: rows.slice(0, cap), ...other, ...(truncated ? { truncated } : {}) };
	return { answer, groups: r.kept.map((g) => g.key) };
}

const keptRows = (r: Ranked): Cell[][] => r.kept.map((g) => [...r.relabel(g.key), ...g.value]);
