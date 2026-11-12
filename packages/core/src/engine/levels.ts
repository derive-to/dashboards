import type { Cell } from "../query/types";
import { readsTotal } from "../result/calc";
import { canonical } from "../value/canonical";
import { type Ranked, ranked } from "./rank";
import { levelRows, type Pass } from "./read";
import { bucketRefs, type Refs, refsOf } from "./refs";
import { fill, perBucketRows, sortSplit, withCalcs } from "./shape";
import type { Level } from "./statement";
import { checkStorage } from "./storage";
import type { Answer } from "./types";

export type { Pass };

/**
 * The per-bucket totals, read when the query returns them or a formula reads them: from the
 * uncut query's rows when the dimensions have cuts.
 */
async function totalsOf(pass: Pass): Promise<{ refs: Refs } & Pick<Answer, "totals">> {
	const { query } = pass;
	const whole = pass.whole ?? pass;
	const wanted = query.total === true;
	const rows =
		wanted || readsTotal(query)
			? await levelRows(whole, { bucket: true, keys: false, nonEmpty: true })
			: [];
	const refs = await refsOf(whole, rows);
	if (!wanted) return { refs };
	return { refs, totals: perBucketRows(query, rows, (b) => bucketRefs(refs, b, true)) };
}

function restriction(pass: Pass, r: Ranked, negate: boolean): Pick<Level, "restrict"> {
	const limited =
		(pass.query.limit !== undefined || r.truncated) && (pass.query.dimensions ?? []).length > 0;
	return limited ? { restrict: { keys: r.kept.map((g) => g.key), negate } } : {};
}

async function timeRows(pass: Pass, r: Ranked, refs: Refs): Promise<Cell[][]> {
	const { query } = pass;
	const split = await levelRows(pass, { bucket: true, keys: true, ...restriction(pass, r, false) });
	const groups = split.map((d) => {
		const total = refs.byBucket.get(canonical([d.bucket]));
		return {
			key: [d.bucket, ...d.key],
			value: withCalcs(query, d.cells, total === undefined ? {} : { total }),
		};
	});
	const dims = (query.dimensions ?? []).length === 0 ? [[]] : r.kept.map((g) => g.key);
	const ctx = { model: pass.input.model, query, span: pass.span, calendar: pass.input.calendar };
	return fill(ctx, sortSplit(query, groups), dims).map((g) => [
		g.key[0] ?? null,
		...r.relabel(g.key.slice(1)),
		...g.value,
	]);
}

const NOT_RANKED: Ranked = { kept: [], dropped: false, truncated: false, relabel: () => [] };

/** Every level of one query, each computed by the database: totals, the rows, then Other. */
export async function answer(pass: Pass): Promise<Answer> {
	const { query } = pass;
	await checkStorage(pass);
	const { refs, ...totals } = await totalsOf(pass);
	const grouped = (query.dimensions ?? []).length > 0;
	if (query.time?.grain === undefined && !grouped) {
		const [only] = await levelRows(pass, { bucket: false, keys: false });
		const cells = only?.cells ?? [];
		const previous = refs.previousWhole === undefined ? {} : { previous: refs.previousWhole };
		// The total is the uncut query's when there is one: Other of a dimension's own limit.
		const total = refs.whole ?? cells;
		return { rows: [withCalcs(query, cells, { total, ...previous })], ...totals };
	}
	return { ...(await groupedRows(pass, grouped, refs)), ...totals };
}

/** The rows of a grouped or time-split query, and Other; cut at the row cap. */
async function groupedRows(pass: Pass, grouped: boolean, refs: Refs): Promise<Answer> {
	const r = grouped ? await ranked(pass, refs) : NOT_RANKED;
	const other = await otherOf(pass, r, refs);
	const rows = pass.query.time?.grain === undefined ? keptRows(r) : await timeRows(pass, r, refs);
	const cap = pass.input.maxRows ?? Infinity;
	const truncated = r.truncated || rows.length > cap;
	return { rows: rows.slice(0, cap), ...other, ...(truncated ? { truncated } : {}) };
}

async function otherOf(pass: Pass, r: Ranked, refs: Refs): Promise<Pick<Answer, "other">> {
	if (pass.query.other !== true || !r.dropped) return {};
	const level = { bucket: true, keys: false, ...restriction(pass, r, true) };
	const rows = await levelRows(pass, level);
	return { other: perBucketRows(pass.query, rows, (b) => bucketRefs(refs, b, false)) };
}

const keptRows = (r: Ranked): Cell[][] => r.kept.map((g) => [...r.relabel(g.key), ...g.value]);
