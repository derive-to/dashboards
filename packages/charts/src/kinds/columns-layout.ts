import type { Env, TimeX } from "../data/types";
import { shadeKeyWidth } from "../marks/shade";
import { LINE, SPACE } from "../theme";
import { type Merge, mergeOf, sizeFor } from "./columns-data";

// How many buckets a column holds follows the room: the plot's width says how wide a bucket's
// own column would be. But the plot's width follows the numbers on the axis (their width is the
// plot's left margin), and those follow the columns' heights, which follow how many buckets a
// column holds. So the two are settled together: the chart is framed, the columns are made as
// wide as that frame needs, and it is framed again with the left margin never narrower than
// before, until the columns fit the frame they are drawn in.

/**
 * The room the key of shaded columns takes over the plot, under the header and any legend: one
 * line of the small grey words, and the gap a plot keeps from the words beside it.
 */
export const KEY_ROOM = LINE.tick + SPACE.under;

/** Whether a key's two numbers and its ramp fit across the picture: one cut short names no scale. */
export const keyFits = (words: readonly [string, string], env: Pick<Env, "width" | "measure">) =>
	shadeKeyWidth(words, env.measure) <= env.width;

/** A frame as this reads it: how wide a bucket's band is in it, and where its plot starts. */
type Room = { frame: { time: { band: number }; plot: { x: number } } };

/** How a chart's buckets are drawn in columns, and the frame that goes with it. */
export type Columns<T> = {
	merge: Merge;
	/** The least room left of the plot the frame was made with. */
	gutter: number;
	/** The frame the columns fit; nothing when the chart has no room, or nothing to draw. */
	room: T | undefined;
};

/**
 * The buckets in columns at least `needed` pixels wide each, and the frame they are drawn in.
 * `framed` frames the chart for buckets in columns of a size, with a least left margin. With
 * no room for a frame, every bucket is in a column of its own: nothing is drawn, so nothing is
 * said to be merged.
 */
export function columnsFor<T extends Room>(
	x: TimeX,
	needed: number,
	framed: (merge: Merge, gutter: number) => T | undefined,
): Columns<T> {
	let merge = mergeOf(x, 1);
	let gutter = 0;
	for (;;) {
		const room = framed(merge, gutter);
		if (room === undefined) return { merge: mergeOf(x, 1), gutter: 0, room };
		const size = sizeFor(room.frame.time.band, needed);
		// Columns already as wide as this frame needs, or every bucket already in one column.
		if (size <= merge.size || merge.slots.length <= 1) return { merge, gutter, room };
		merge = mergeOf(x, size);
		gutter = Math.max(gutter, room.frame.plot.x);
	}
}
