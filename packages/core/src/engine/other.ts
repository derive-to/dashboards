import { columnsLess } from "./numbers";
import type { Ranked } from "./rank";
import { levelRows, measureLayout, type Pass } from "./read";
import { bucketRefs, type Refs } from "./refs";
import { type Decoded, decodeCells, perBucketRows } from "./shape";
import type { Level } from "./statement";
import type { Answer } from "./types";

/** Only the kept groups' rows, or, negated, only the others', when a limit or the cap cut the groups. */
export function restriction(pass: Pass, r: Ranked, negate: boolean): Pick<Level, "restrict"> {
	const limited =
		(pass.query.limit !== undefined || r.truncated) && (pass.query.dimensions ?? []).length > 0;
	return limited ? { restrict: { keys: r.kept.map((g) => g.key), negate } } : {};
}

/** Whether Other is the total less the kept groups: every measure adds up, and one bucket. */
const subtracts = (pass: Pass) =>
	pass.query.time?.grain === undefined && pass.p.measures.every((m) => m.additive === true);

/** The rows the kept groups leave out, from the query's total row. */
function lessKept(pass: Pass, total: Decoded, r: Ranked): Decoded {
	const raw = columnsLess(
		total.raw,
		r.kept.map((g) => g.raw),
	);
	return { ...total, raw, cells: decodeCells(measureLayout(pass.p), raw) };
}

async function otherRows(pass: Pass, r: Ranked, total: Decoded | undefined): Promise<Decoded[]> {
	const whole = subtracts(pass)
		? (total ?? (await levelRows(pass, { bucket: false, keys: false, nonEmpty: true }))[0])
		: undefined;
	if (whole !== undefined) return [lessKept(pass, whole, r)];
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
	total: Decoded | undefined,
): Promise<Pick<Answer, "other">> {
	if (pass.query.other !== true || !r.dropped) return {};
	const rows = await otherRows(pass, r, total);
	return { other: perBucketRows(pass.query, rows, (b) => bucketRefs(refs, b, false)) };
}
