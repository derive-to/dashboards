import type { Cell } from "../query/types";
import { type CalcRefs, readsTotal } from "../result/calc";
import type { Key } from "../result/order";
import type { Primitive } from "../types/primitives";
import { canonical } from "../value/canonical";
import { levelRows, type Pass } from "./read";
import type { Decoded } from "./shape";

/**
 * What a calc with a function reads besides a group's own row, as measure cells: every row of
 * each time bucket, every row of the range, and every row of the comparison period. Each is
 * computed by the database from rows, so a share of a distinct count is of the true total.
 */
export type Refs = {
	byBucket: ReadonlyMap<string, readonly Cell[]>;
	whole?: readonly Cell[];
	previousWhole?: readonly Cell[];
};

const bucketId = (bucket: Primitive) => canonical([bucket]);

/** Every row of the range: the one total without a grain, else one more read. */
async function wholeOf(pass: Pass, totals: readonly Decoded[]) {
	if (pass.query.time?.grain === undefined) return totals[0]?.cells;
	return (await levelRows(pass, { bucket: false, keys: false, nonEmpty: true }))[0]?.cells;
}

/** The reference rows of one query, from its per-bucket totals. */
export async function refsOf(pass: Pass, totals: readonly Decoded[]): Promise<Refs> {
	const byBucket = new Map(totals.map((t) => [bucketId(t.bucket), t.cells]));
	const whole = readsTotal(pass.query) ? await wholeOf(pass, totals) : undefined;
	const previousWhole =
		pass.previous === undefined
			? undefined
			: (await levelRows(pass.previous, { bucket: false, keys: false, nonEmpty: true }))[0]?.cells;
	return {
		byBucket,
		...(whole === undefined ? {} : { whole }),
		...(previousWhole === undefined ? {} : { previousWhole }),
	};
}

/** A bucket's row of Other or totals reads its bucket's total; totals also read the period's. */
export function bucketRefs(refs: Refs, bucket: Primitive, previous: boolean): CalcRefs {
	const total = refs.byBucket.get(bucketId(bucket));
	return {
		...(total === undefined ? {} : { total }),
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
