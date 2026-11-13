import type { Cell } from "../query/types";
import { readsTotal } from "../result/calc";
import type { Key } from "../result/order";
import { otherOf, restriction } from "./other";
import { type Groups, type Ranked, ranked, readGroups } from "./rank";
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

/**
 * The per-bucket totals, read when the query returns them or a formula reads them: from the
 * uncut query's rows when the dimensions have cuts.
 */
async function totalsOf(pass: Pass): Promise<Totals> {
	const whole = pass.whole ?? pass;
	const rows =
		pass.query.total === true || readsTotal(pass.query)
			? await levelRows(whole, { bucket: true, keys: false, nonEmpty: true })
			: [];
	return totalsFrom(pass, rows);
}

/**
 * Whether the total is read beside the groups, as windows over them: a grouped query without a
 * grain or cuts whose measures all merge over groups (no distinct count or percentile), and
 * which returns its total or has a formula that reads it. One statement then reads both.
 */
const totalsInGroups = (pass: Pass): boolean =>
	pass.whole === undefined &&
	pass.query.time?.grain === undefined &&
	pass.reads.windowTotals &&
	(pass.query.total === true || readsTotal(pass.query));

async function timeRows(pass: Pass, r: Ranked, refs: Refs): Promise<Cell[][]> {
	const { query } = pass;
	const split = await levelRows(pass, { bucket: true, keys: true, ...restriction(pass, r, false) });
	const groups = split.map((d) => ({
		key: [d.bucket, ...d.key],
		value: withCalcs(query, d.cells, totalRefs(refs, d.bucket)),
	}));
	const dims = (query.dimensions ?? []).length === 0 ? [[]] : r.kept.map((g) => g.key);
	const ctx = { model: pass.input.model, query, span: pass.span, calendar: pass.input.calendar };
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
	if (grouped && totalsInGroups(pass)) {
		const read = await readGroups(pass, true);
		const { refs, own, ...totals } = await totalsFrom(
			pass,
			read.total === undefined ? [] : [read.total],
		);
		const { answer, groups } = await groupedRows(pass, read, refs, own);
		return { answer: { ...answer, ...totals }, groups };
	}
	const [{ refs, own, ...totals }, read] = await both(
		pass.concurrent,
		() => totalsOf(pass),
		() => rowsRead(pass, grouped),
	);
	if (read.only !== undefined)
		return { answer: { rows: [onlyRow(pass, refs, read.only)], ...totals } };
	const { answer, groups } = await groupedRows(pass, read.groups, refs, own);
	return { answer: { ...answer, ...totals }, ...(grouped ? { groups } : {}) };
}

/** The read besides the totals: the groups, the one row of a query with neither, or nothing yet. */
async function rowsRead(
	pass: Pass,
	grouped: boolean,
): Promise<{ groups?: Groups; only?: Decoded[] }> {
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
	read: Groups | undefined,
	refs: Refs,
	own: Decoded | undefined,
): Promise<Answered & { groups: readonly Key[] }> {
	const r = read === undefined ? NOT_RANKED : await ranked(pass, refs, read);
	const [other, rows] = await both(
		pass.concurrent,
		() => otherOf(pass, r, refs, own),
		() => (pass.query.time?.grain === undefined ? keptRows(r) : timeRows(pass, r, refs)),
	);
	const cap = pass.input.maxRows ?? Infinity;
	const truncated = r.truncated || rows.length > cap;
	const answer = { rows: rows.slice(0, cap), ...other, ...(truncated ? { truncated } : {}) };
	return { answer, groups: r.kept.map((g) => g.key) };
}

const keptRows = (r: Ranked): Cell[][] => r.kept.map((g) => [...r.relabel(g.key), ...g.value]);
