import { checkInput, HEADER, keysOf } from "../data/clean";
import type { Points } from "../data/format";
import type { Env, Header, Measure, ValueIn } from "../data/types";
import { bare, headerNodes } from "../layout/frame";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { hasRoom, leftOf, leftOut, rowsMore, rowsZero, sizingOf, wantsOf } from "./row-chart";
import { cleaned, type WaterfallStep as Given, walked } from "./waterfall-data";
import { layoutOf } from "./waterfall-layout";
import { joinNodes, rowNodes, type WaterfallAt } from "./waterfall-marks";
import { describeWaterfall, stopOf } from "./waterfall-words";

// A waterfall: how a total became another, one row per step, lying down so every name reads. A
// total is a quiet bar from zero; a change floats from the running total before it to the one
// after it, green when it moves the measure the good way, red the other, grey when its number
// reads as none, and the chart's own colour when the measure says no way is better. With no
// numbers written nothing on the page says good or bad, so a change is drawn neutral: grey when
// the measure has a better way, the chart's own colour when it has none. A change in a share is
// written in points when the host says how, else as its two values, never as a percent. A
// hairline joins each bar's end to the next bar's start, so the eye can follow the running total
// down the rows; it breaks at a step with no value. When the rows do not all fit, the changes
// just before a closing total are left out, a line says how many, and the closing total is kept
// under it, with no hairline across the gap.

/** A step of a waterfall as a host gives it: its value a number, decimal text, or null. */
export type WaterfallStep<V extends ValueIn = ValueIn> = Given<V>;

export type WaterfallOptions = Header & {
	measure: Measure;
	/** The palette place of the changes when the measure says no way is better. */
	slot?: number;
	/**
	 * How the host writes a change in a share, in points: "4 pts" for a size of 4, with no sign;
	 * the chart adds the sign.
	 */
	points?: Points;
};

/** The keys waterfallChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<WaterfallOptions>({ ...HEADER, measure: true, slot: true, points: true });

/** A waterfall of totals and the changes between them. */
export function waterfallChart(
	given: readonly WaterfallStep[],
	options: WaterfallOptions,
	env: Env,
): Scene {
	checkInput({ what: "steps", data: given }, options, env, { known: KEYS, needs: ["measure"] });
	const { measure } = options;
	const rows = walked(cleaned(given));
	if (env.sizing === true) {
		const drawn = rows.some(({ leg }) => leg.known);
		return sizingOf(env, { header: options }, { count: rows.length, drawn });
	}
	const layout = layoutOf(rows, options, env);
	const { frame, reach, x, kept, moreSlot, drawn, numbers, plot } = layout;
	const { points } = options;
	// With nothing to draw, or no room for a row, the chart is its header and its words, and
	// says of its rows only how many it was given.
	const roomy = hasRoom(frame, reach, drawn);
	const summary = describeWaterfall(rows, { measure, points, shown: roomy ? kept.length : 0 });
	if (!roomy) return bare(env, options, summary);
	const own = seriesPaint(options.slot ?? 0);
	const at: WaterfallAt = { frame, x, measure, points, own, numbers, env };
	const placed = kept.map(({ row, slot }) => ({ row, slot, nodes: rowNodes(row, slot, at) }));
	const left = leftOut(
		rows,
		placed.map(({ row }) => row),
	);
	return {
		width: env.width,
		height: env.height,
		plot,
		natural: frame.natural,
		summary,
		...leftOf(left),
		...wantsOf(frame),
		nodes: [
			...headerNodes(env, options),
			...joinNodes(kept, at),
			...placed.flatMap(({ nodes }) => nodes),
			...rowsZero(
				kept.map(({ slot }) => slot),
				{ frame, x, plot },
			),
			...rowsMore(left, { frame, env, slot: moreSlot }),
		],
		hover: {
			snap: "y",
			stops: placed.map(({ row, slot, nodes }) => stopOf(row, slot, { ...at, nodes })),
		},
	};
}
