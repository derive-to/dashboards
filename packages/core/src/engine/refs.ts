import type { Cell } from "../query/types";
import { type CalcRefs, readsTotal } from "../result/calc";
import type { Key } from "../result/order";
import type { Primitive } from "../types/primitives";
import { canonical } from "../value/canonical";
import { both, levelRows, type Pass } from "./reader";
import type { Decoded } from "./shape";

/**
 * What a formula reads besides a group's own row, as measure cells: every row of
 * each time bucket, every row of the range, and every row of the comparison period. Each is
 * computed by the database from rows, so a share of a distinct count is of the true total.
 */
export type Refs = {
	byBucket: ReadonlyMap<string, readonly Cell[]>;
	whole?: readonly Cell[];
	previousWhole?: readonly Cell[];
};

const bucketId = (bucket: Primitive) => canonical([bucket]);

/** The measures over every row a pass reads, read as one level. */
async function wholeRow(pass: Pass) {
	const nonEmpty = (pass.query.dimensions?.length ?? 0) > 0;
	return (await levelRows(pass, { bucket: false, keys: false, nonEmpty }))[0]?.cells;
}

/** Every row of the range: the one total without a grain, else one more read. */
function wholeOf(pass: Pass, totals: readonly Decoded[]) {
	if (pass.query.time?.grain === undefined) return totals[0]?.cells;
	return wholeRow(pass);
}

/** The reference rows of one query, from its per-bucket totals. */
export async function refsOf(pass: Pass, totals: readonly Decoded[]): Promise<Refs> {
	const byBucket = new Map(totals.map((t) => [bucketId(t.bucket), t.cells]));
	const scope = pass.whole ?? pass;
	const grouped = (pass.query.dimensions?.length ?? 0) > 0;
	// Only totals read the uncut period. A segment's Other reads its own prior population.
	const previous = grouped
		? pass.query.total === true
			? scope.previous
			: undefined
		: pass.previous;
	const [whole, previousWhole] = await both(
		pass.concurrent,
		() => (readsTotal(pass.query) ? wholeOf(scope, totals) : undefined),
		() => (previous === undefined ? undefined : wholeRow(previous)),
	);
	return {
		byBucket,
		...(whole === undefined ? {} : { whole }),
		...(previousWhole === undefined ? {} : { previousWhole }),
	};
}

/** The totals a row of `bucket` reads: the range's, and its bucket's (the range's without one). */
export function totalRefs(refs: Refs, bucket?: Primitive): CalcRefs {
	const own = bucket === undefined ? refs.whole : refs.byBucket.get(bucketId(bucket));
	return {
		...(refs.whole === undefined ? {} : { total: refs.whole }),
		...(own === undefined ? {} : { bucket: own }),
	};
}

/** A bucket's row of Other or totals reads its totals; a total also reads the period's. */
export function bucketRefs(refs: Refs, bucket: Primitive, previous: boolean): CalcRefs {
	return {
		...totalRefs(refs, bucket),
		...(previous && refs.previousWhole !== undefined ? { previous: refs.previousWhole } : {}),
	};
}

/** Each group's row in the comparison period, read for the groups given; none without a change. */
export async function previousByKey(
	pass: Pass,
	keys: readonly Key[],
): Promise<ReadonlyMap<string, readonly Cell[]>> {
	if (pass.previous === undefined || keys.length === 0) return new Map();
	const rows = await levelRows(pass.previous, {
		bucket: false,
		keys: true,
		restrict: { keys, negate: false },
	});
	return new Map(rows.map((r) => [canonical(r.key), r.cells]));
}
