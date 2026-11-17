import type { Bucket, TimeX } from "../data/types";

// Time along x. Buckets are placed by their real instants, so a bucket the data skips leaves
// its room empty and the gap shows. A line's points sit at their buckets' middles and run edge
// to edge; bars take a band each, all one width, the width of the shortest bucket.

export type TimeScale = {
	/** A bucket's middle, in pixels. */
	center: (index: number) => number;
	/** The width of one bucket's band, in pixels. */
	band: number;
	/** An instant's place, in pixels. */
	at: (ms: number) => number;
};

const middle = (b: Bucket) => (b.from + b.to) / 2;

/**
 * The scale for some buckets over a pixel range. With `bands`, the range runs from the first
 * bucket's start to the last one's end, so every bar is whole; without, from the first middle
 * to the last, so a line touches both edges.
 */
export function timeScale(
	x: TimeX,
	range: { from: number; to: number },
	bands: boolean,
): TimeScale {
	const first = x.buckets[0];
	const last = x.buckets.at(-1);
	if (first === undefined || last === undefined) return flat(range);
	const start = bands ? first.from : middle(first);
	const end = bands ? last.to : middle(last);
	if (end <= start) return flat(range);
	const perMs = (range.to - range.from) / (end - start);
	const at = (ms: number) => range.from + (ms - start) * perMs;
	const shortest = Math.min(...x.buckets.map((b) => b.to - b.from));
	return { at, band: shortest * perMs, center: (i) => at(middle(x.buckets[i] ?? first)) };
}

/** One bucket, or none: everything sits in the middle of the range. */
function flat(range: { from: number; to: number }): TimeScale {
	const mid = (range.from + range.to) / 2;
	return { at: () => mid, band: range.to - range.from, center: () => mid };
}

/** Whether a bucket follows the one before it with no bucket missing between. */
export function follows(buckets: readonly Bucket[], index: number): boolean {
	const before = buckets[index - 1];
	const bucket = buckets[index];
	if (before === undefined || bucket === undefined) return false;
	// A clock change moves a boundary by an hour; a missing bucket leaves a bucket's length.
	return bucket.from - before.to < (bucket.to - bucket.from) / 2;
}

/** Whether a bucket's value is not whole at its start: the data begins part of the way into it. */
export const starting = (bucket: Bucket | undefined) =>
	bucket?.partial === "start" || bucket?.partial === "both";

/** Whether a bucket's value is not whole at its end: the period still running. */
export const running = (bucket: Bucket | undefined) =>
	bucket?.partial === "end" || bucket?.partial === "both";
