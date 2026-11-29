import { type Band, type Banding, bandsOf, countsIn, type Sorted } from "../data/bands";
import { type Checked, drawable } from "../data/clean";
import { type Kept, once } from "../data/remember";
import type { ValueIn } from "../data/types";

// A histogram's bins, and which bins a highlighted range takes. How its values are cut into
// even bands on round edges, the run of values those bands are drawn across, and how a count
// is written are the rules every chart of a spread shares (`data/bands.ts`): a bin is one of
// those bands with how many values it holds. A bin is in a range when it overlaps the range at
// all, so a narrow range inside one bin still takes that bin; the colour and the words both
// read this one rule.

export {
	countReads,
	edgesOf,
	levelsOf,
	medianOf,
	onePoint,
	type Sorted,
	sortedOf,
	spanAcross,
} from "../data/bands";

/** One bin: its edges, and how many values fall in it. */
export type Bin = Band & { count: number };

// What does not change with the width (the values that can be drawn) is worked out once a list
// of values: a chart drawn again for a new size (a resize) bins them again, and does not read
// them again. A list changed in place is checked anew, so read again (`once`, by the list as
// checked).
const FINITE: Kept<Checked<readonly ValueIn[]>, readonly number[]> = new WeakMap();

/** The values that can be drawn: missing and non-finite values are left out. */
export function finiteOf(checked: Checked<readonly ValueIn[]>): readonly number[] {
	return once(FINITE, checked, [], () =>
		checked.data.flatMap((v, i) => {
			const value = drawable(v, "values[#]", i);
			return value === null ? [] : [value];
		}),
	);
}

/**
 * The values in bins: the bands they are cut into (`bandsOf`), as many as asked for (`bins`) or
 * as the data asks for, each with its count. The edges are known before the values are counted:
 * only the bands that fit are.
 */
export function binsOf(values: Sorted, at: Omit<Banding, "count"> & { bins?: number }): Bin[] {
	const { bins, ...banding } = at;
	const bands = bandsOf(values, { ...banding, count: bins });
	const counts = countsIn(values, bands);
	return bands.map((band, i) => ({ ...band, count: counts[i] ?? 0 }));
}

/**
 * Whether a bin overlaps a range, its lower end first (as `finiteRange` reads one): they share
 * more than an edge, or one is a point in the other.
 */
function overlaps(one: Bin, range: readonly [number, number], last: boolean): boolean {
	const [low, high] = range;
	if (low === high) return one.from <= low && (low < one.to || (last && low === one.to));
	if (one.from === one.to) return low <= one.from && one.from <= high;
	return one.from < high && one.to > low;
}

/** The bins a range takes; every bin when there is no range. */
export const taken = (
	bins: readonly Bin[],
	range: readonly [number, number] | undefined,
): ReadonlySet<Bin> =>
	new Set(bins.filter((b, i) => range === undefined || overlaps(b, range, i === bins.length - 1)));
