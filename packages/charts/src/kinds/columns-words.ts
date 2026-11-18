import type { Env, TimeX } from "../data/types";
import { wordsOf } from "../data/words";
import { counted } from "../describe";
import { evenSize, type Merge } from "./columns-data";
import type { TimePlan } from "./time-chart";

// What a column chart says of buckets drawn several to a column: a sentence in its summary, and
// a note beside each bucket a pointer finds, so a reader of the tooltip or of a table of the
// stops knows the column over a bucket is an average and the value beside it is the bucket's own.

/**
 * What a chart whose columns hold several buckets says of it; nothing for a chart with a
 * column a bucket. The summary says how many buckets a column averages ("about" when the
 * columns do not all hold as many: months of different lengths, a longer last column); each
 * bucket's stop says how many its own column does.
 */
export function mergedWords(
	merge: Merge,
	x: TimeX,
	env: Env,
): Pick<TimePlan, "also" | "noteAt" | "footnote"> {
	if (merge.size <= 1) return {};
	const words = wordsOf(env);
	const each = counted(merge.size, x.grain);
	const said = evenSize(merge) === merge.size ? each : `about ${each}`;
	return {
		footnote: words.merged(merge.size, x.grain, evenSize(merge) !== merge.size),
		also: [`Merged: each column is the average of ${said}`],
		noteAt: (bucket) => {
			const slot = merge.slots[merge.slotOf[bucket] ?? -1];
			const held = slot === undefined ? 1 : slot.to - slot.from;
			return held > 1 ? words.averaged(held) : undefined;
		},
	};
}
