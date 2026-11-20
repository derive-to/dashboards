import type { Env } from "../data/types";
import { lengthsOn, type Place } from "../scale/value";
import type { Box } from "../scene/types";
import { LINE } from "../theme";
import type { FunnelOptions } from "./funnel";
import { type FunnelStep, stepText } from "./funnel-data";
import { barThick, type Reach, ROW, type RowFrame, reachOf, rowFrame, rowPlot } from "./row-chart";

// Where a funnel's rows go. A funnel is a row chart whose rows may grow taller than a bar row's:
// the room between two bars holds the share that went on from one step to the next, a line of
// small words. Its bars all start at one edge, their lengths on a scale from zero. When the
// steps do not all fit, the first are drawn: a funnel is read from its top.

/** The room between two bars that hold the share that went on between them: a line of small words. */
const TALKING = LINE.tick;

/** The row frame, the bars' ends and scale, how thick a bar is, and which steps are drawn. */
export type FunnelLayout = {
	frame: RowFrame;
	reach: Reach;
	x: Place;
	thick: number;
	/** Whether the gaps between the bars hold words. */
	talks: boolean;
	/** The steps drawn: the first that fit, in their order. */
	kept: FunnelStep[];
	/** Whether any step has a value to draw. */
	drawn: boolean;
	/** Whether the rows' numbers are written: all of them, or none when the widest has no room. */
	numbers: boolean;
	/** The box the rows drawn take. */
	plot: Box;
};

/** A funnel's rows: a row may grow by the room the words between two bars take, past a bar row's most. */
export const rowRule = (options: FunnelOptions) => ({
	header: options,
	most: ROW.most + TALKING - ROW.between,
});

/** Where the steps go and which of them are drawn. */
export function layoutOf(
	steps: readonly FunnelStep[],
	options: FunnelOptions,
	env: Env,
): FunnelLayout {
	const values = steps.flatMap((s) => (s.value === null ? [] : [s.value]));
	const frame = rowFrame(
		steps.map((s) => s.label),
		rowRule(options),
		env,
	);
	const written = steps.filter((s) => s.value !== null).map((s) => stepText(s, options.measure));
	const reach = reachOf(frame, written, { env });
	// The gaps hold words only when the bars keep the thickness they have in the tightest rows.
	const talks = barThick(frame.rowHeight, TALKING) >= barThick(ROW.least);
	const kept = steps.slice(0, frame.shown);
	return {
		frame,
		reach,
		// The scale runs to the largest step; a later step larger than the first still fits.
		x: lengthsOn(values, reach.from, reach.to),
		thick: barThick(frame.rowHeight, talks ? TALKING : ROW.between),
		talks,
		kept,
		drawn: values.length > 0,
		numbers: reach.fits,
		plot: rowPlot(frame, reach, kept.length),
	};
}
