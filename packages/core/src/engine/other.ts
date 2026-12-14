import type { Ranked } from "./rank";
import { type Level, levelRows, type Pass } from "./reader";
import { aggregateRow, bucketRefs, type Refs } from "./refs";
import { type Decoded, perBucketRows } from "./shape";
import type { Answer } from "./types";

/**
 * Only the kept groups' rows, or, negated, only the others', when a limit or the cap cut the
 * groups, or only some were read (`Pass.within`).
 */
export function restriction(pass: Pass, r: Ranked, negate: boolean): Pick<Level, "restrict"> {
	const cut = pass.query.limit !== undefined || r.truncated || pass.within !== undefined;
	const limited = cut && (pass.query.dimensions ?? []).length > 0;
	return limited ? { restrict: { keys: r.kept.map((g) => g.key), negate } } : {};
}

/**
 * Other as the total less the kept groups, when the reader can subtract (every measure adds
 * up) and there is one bucket; otherwise undefined.
 */
const subtracting = (pass: Pass) =>
	pass.query.time?.grain === undefined ? pass.reads.lessKept : undefined;

async function otherRows(pass: Pass, r: Ranked, total: Decoded | undefined): Promise<Decoded[]> {
	const less = subtracting(pass);
	const whole =
		less === undefined
			? undefined
			: (total ?? (await levelRows(pass, { bucket: false, keys: false, nonEmpty: true }))[0]);
	if (less !== undefined && whole !== undefined)
		return [
			less(
				whole,
				r.kept.map((g) => g.raw),
			),
		];
	return levelRows(pass, { bucket: true, keys: false, ...restriction(pass, r, true) });
}

/**
 * Other: the rows of the groups the limit left out, per bucket. When every measure adds up and
 * there is no grain, it is the query's own total less the kept groups, column by column, so no
 * statement reads the rows left out (none at all when the total was read already); otherwise
 * the database reads them. `total` is this query's total row, when it was read.
 */
export async function otherOf(
	pass: Pass,
	r: Ranked,
	refs: Refs,
	read: { total?: Decoded | undefined; other?: Decoded },
): Promise<Pick<Answer, "other">> {
	if (pass.query.other !== true || (!r.dropped && read.other === undefined)) return {};
	const rows = read.other === undefined ? await otherRows(pass, r, read.total) : [read.other];
	const previous = pass.previous && (await aggregateRow(pass.previous, restriction(pass, r, true)));
	return { other: perBucketRows(pass.query, rows, (b) => bucketRefs(refs, b, previous)) };
}
