import type { Env, Reads, TimeX } from "../data/types";
import { wordsOf } from "../data/words";
import { counted } from "../describe";
import { evenSize, type Merge, type Shade } from "./columns-data";
import type { TimePlan } from "./time-chart";

// What a column chart says of buckets drawn several to a column: a sentence in its summary, and
// a note beside each bucket a pointer finds, so a reader of the tooltip or of a table of the
// stops knows the column over a bucket is an average and the value beside it is the bucket's own.
// And what the key of columns shaded by their value says: the two ends of the shade.

/**
 * The two ends of a shade as its key writes them: zero, where a column is palest, and the value
 * furthest from zero, where it is deepest, as that value is (a loss is written as a loss). Short,
 * as an axis writes its numbers, or in full where short they read alike. None where they read
 * alike even in full: a ramp between two of one number says nothing.
 */
export function shadeWords(
	shade: Shade,
	reads: Pick<Reads, "tick" | "text">,
): readonly [string, string] | undefined {
	return [reads.tick, reads.text]
		.map((write): readonly [string, string] => [write(0), write(shade.furthest)])
		.find(([least, most]) => least !== most);
}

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
