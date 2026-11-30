import { type Checked, checkInput, HEADER, keysOf } from "../data/clean";
import { percentText } from "../data/format";
import { type Kept, once } from "../data/remember";
import type { Env, Header, Measure, ValueIn } from "../data/types";
import { wordsOf } from "../data/words";
import { bare, headerNodes, whyBare } from "../layout/frame";
import { leftOf, leftOut, unseenOf } from "../marks/more";
import type { Scene } from "../scene/types";
import { paintAt, paintsOf } from "../theme";
import { cleaned, type PartRow as Given, type PartNames, type PartSort } from "./parts-data";
import { layoutOf, leastShare } from "./parts-layout";
import { labelsOf, type PartsAt, segmentNodes, tableNodes, totalNodes } from "./parts-marks";
import { drawnOf, wholeOf } from "./parts-whole";
import { columnsOf, describeParts, labelOfShare, stopOf, unseenRows } from "./parts-words";

// Parts of a whole drawn as one bar: each part a segment as long as its share, in the order
// given or by value, parted by a gap of the surface. It is what this library draws where others
// draw a pie: lengths along one line read more truly than angles, and the labels sit right on
// the parts. Each part is named over its segment with its share and value; labels that would
// collide slide apart along the line and are tied to their segments by leaders (a thin grey
// tick where one runs straight, the part's own colour where a label had to move away), then a
// second line takes the ones that moved, then the smallest parts lose their label and are named
// in rows under the bar. With no room over the bar, the bar stands alone with a row per part
// under it. Asked to name its parts under the bar (for a bar right below a headline, which
// names over it would crowd), it sets the same labels mirrored below the bar, by the same
// steps. Every segment is named, beside it or in its row: with no room for that, the chart
// draws no colour and says it is too small to draw. Past the palette's colours the smallest
// parts fold into Other, which says how many it holds, and so do parts too thin for a pointer
// to find when two or more are; a lone one keeps its segment, found in a band wide enough to
// find. A part with no value has no segment, nor does one below zero (it has no length in a
// whole): each is named in the rows (by why, on the line under them, when they have no room),
// the reader's table and the summary, and the shares, of the parts drawn, are said to leave it
// out. Given no rows, or a measure that does not add up (it has no whole), it draws no bar and
// says why where the bar would be.

/** A part of a whole as a host gives it: its value a number, decimal text, or null. */
export type PartRow<V extends ValueIn = ValueIn> = Given<V>;
export type { PartSort } from "./parts-data";

export type PartsOptions = Header & {
	measure: Measure;
	/** In the order given (the default), or by value, largest first. Other is last either way. */
	sort?: PartSort;
	/** Where the parts are named: over the bar (the default), or under it. */
	names?: "over" | "under";
};

/** The keys partsChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<PartsOptions>({ ...HEADER, measure: true, sort: true, names: true });

/** The orders the chart takes, and the places it names its parts. */
const SORTS: readonly PartSort[] = ["given", "value"];
const NAMES: readonly PartNames[] = ["over", "under"];

/**
 * Each list of parts as read, with the measure it was read by, while it holds what it held
 * (`once`, by the list as checked): a resize reads it no more.
 */
const READ: Kept<Checked<readonly PartRow[]>, ReturnType<typeof cleaned>> = new WeakMap();

/** A whole and its parts as one bar of segments. */
export function partsChart(rows: readonly PartRow[], options: PartsOptions, env: Env): Scene {
	const checked = checkInput({ what: "parts", data: rows }, options, env, {
		known: KEYS,
		needs: ["measure"],
		choices: { sort: SORTS, names: NAMES },
	});
	const { measure, names = "over" } = options;
	const parts = once(READ, checked, [measure], () => cleaned(rows, measure));
	const words = wordsOf(env);
	const says = { measure, percent: percentText(env.locale), words };
	const adds = measure.additive !== false;
	const whole = wholeOf(adds ? parts : [], { ...says, least: leastShare(env), sort: options.sort });
	const layout = layoutOf(whole, { header: options, env, says, names });
	// Asked only how tall it would be, it answers with its header and that height, wherever it
	// has room across for its bar.
	if (env.sizing === true)
		return { ...bare(env, options, ""), ...(layout.across ? { natural: layout.natural } : {}) };
	const summary = describeParts(parts, { ...says, adds, whole });
	// With no room for the bar and a way to name every part it would draw, it says it is too small.
	if (parts.length === 0 || !adds || !layout.roomy)
		return bare(env, options, summary, whyBare({ rows: parts.length > 0, whole: adds }, words));
	const tones = paintsOf(whole.slices.map((s) => s.tint));
	const paints = new Map(whole.slices.map((slice, i) => [slice, paintAt(tones, i)]));
	const at: PartsAt = { ...says, layout, whole, paints, env };
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		natural: layout.natural,
		summary,
		...leftOf(leftOut(parts, drawnOf(whole))),
		nodes: [
			...headerNodes(env, options),
			...segmentNodes(at),
			...labelsOf(at),
			...totalNodes(at),
			...tableNodes(at),
		],
		hover: {
			snap: "x",
			stops: layout.segments.map((segment) => stopOf(segment, at)),
			columns: columnsOf(measure, labelOfShare(whole, words)),
			...unseenOf(unseenRows(whole.unseen, says, whole.slices.length > 0)),
		},
	};
}
