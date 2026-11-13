import type { Cell } from "../query/types";
import { readsTotal } from "../result/calc";
import { otherOf, restriction } from "./other";
import { type Groups, type Ranked, ranked, readGroups } from "./rank";
import { levelRows, type Pass } from "./read";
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
	pass.p.measures.every((m) => m.parts !== undefined) &&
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

/**
 * Every level of one query, each computed by the database: totals, the rows, then Other. A
 * decimal column holding NaN in any row is refused by the first level that reads every row.
 */
export async function answer(pass: Pass): Promise<Answer> {
	const { query } = pass;
	const grouped = (query.dimensions ?? []).length > 0;
	if (grouped && totalsInGroups(pass)) {
		const read = await readGroups(pass, true);
		const { refs, own, ...totals } = await totalsFrom(
			pass,
			read.total === undefined ? [] : [read.total],
		);
		return { ...(await groupedRows(pass, read, refs, own)), ...totals };
	}
	const { refs, own, ...totals } = await totalsOf(pass);
	if (query.time?.grain === undefined && !grouped)
		return { rows: [await onlyRow(pass, refs)], ...totals };
	const read = grouped ? await readGroups(pass, false) : undefined;
	return { ...(await groupedRows(pass, read, refs, own)), ...totals };
}

/** The one row of a query with no dimension and no grain. */
async function onlyRow(pass: Pass, refs: Refs): Promise<Cell[]> {
	const [only] = await levelRows(pass, { bucket: false, keys: false });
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
): Promise<Answer> {
	const r = read === undefined ? NOT_RANKED : await ranked(pass, refs, read);
	const other = await otherOf(pass, r, refs, own);
	const rows = pass.query.time?.grain === undefined ? keptRows(r) : await timeRows(pass, r, refs);
	const cap = pass.input.maxRows ?? Infinity;
	const truncated = r.truncated || rows.length > cap;
	return { rows: rows.slice(0, cap), ...other, ...(truncated ? { truncated } : {}) };
}

const keptRows = (r: Ranked): Cell[][] => r.kept.map((g) => [...r.relabel(g.key), ...g.value]);
