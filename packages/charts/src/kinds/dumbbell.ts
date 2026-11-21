import { checkInput, HEADER, keysOf } from "../data/clean";
import type { Env, Header, ValueIn } from "../data/types";
import { bare, headerNodes } from "../layout/frame";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import {
	anyValue,
	cleaned,
	type DumbbellSort,
	type DumbbellRow as Given,
	ordered,
} from "./dumbbell-data";
import { keyOver, layoutOf, rowRule } from "./dumbbell-layout";
import { axisNodes, type DumbbellAt, rowNodes } from "./dumbbell-marks";
import { describeDumbbell, stopOf, type Wording } from "./dumbbell-words";
import { hasRoom, leftOf, leftOut, rowsMore, sizingOf, wantsOf } from "./row-chart";

// A dumbbell: each thing's value then and now, one row per thing, lying down like ranked bars
// so every name has room. The hollow dot is where it was, the filled dot where it is, and the
// link between them is the change, coloured by whether it went the way the measure wants. A key
// over the rows names the two dots; a light axis under the rows gives the scale.

export type { DumbbellSort } from "./dumbbell-data";

/** A row of a dumbbell as a host gives it: each end a number, decimal text, or null. */
export type DumbbellRow<V extends ValueIn = ValueIn> = Given<V>;

/** A dumbbell's words (its measure, the names of its two ends, its points), and how it is drawn. */
export type DumbbellOptions = Header &
	Wording & {
		/** By the value now, largest first (the default), by the change, or in the order given. */
		sort?: DumbbellSort;
		/** The palette place of the chart's own colour, every row's when the measure has no better way. */
		slot?: number;
	};

/** The keys dumbbellChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<DumbbellOptions>({
	...HEADER,
	measure: true,
	points: true,
	fromLabel: true,
	toLabel: true,
	sort: true,
	slot: true,
});

/** Each thing's value then and now, as a dot and a dot joined by the change. */
export function dumbbellChart(
	rows: readonly DumbbellRow[],
	options: DumbbellOptions,
	env: Env,
): Scene {
	checkInput({ what: "rows", data: rows }, options, env, {
		known: KEYS,
		needs: ["measure", "fromLabel", "toLabel"],
	});
	const all = ordered(cleaned(rows), options.sort ?? "value");
	if (env.sizing === true)
		return sizingOf(env, rowRule(options, keyOver(options, env)), {
			count: all.length,
			drawn: anyValue(all),
		});
	const layout = layoutOf(all, options, env);
	const { frame, plot, x, kept, zero } = layout;
	// With nothing to draw, or no room for a row across or down, the chart is its header and its
	// words, and says of its rows only how many it was given.
	const roomy = hasRoom(frame, layout.reach, layout.drawn);
	const summary = describeDumbbell(all, { ...options, shown: roomy ? kept.length : 0 });
	if (!roomy) return bare(env, options, summary);
	const { measure, points } = options;
	const own = seriesPaint(options.slot ?? 0);
	const at: DumbbellAt = { frame, x, zero, measure, points, written: layout.written, own, env };
	const placed = kept.map((row, slot) => ({ row, slot, nodes: rowNodes(row, slot, at) }));
	const left = leftOut(all, kept);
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
			...(layout.legend?.nodes ?? []),
			...axisNodes(layout, { measure, env }),
			...placed.flatMap(({ nodes }) => nodes),
			...rowsMore(left, { frame, env, y: layout.moreY }),
		],
		hover: {
			snap: "y",
			stops: placed.map(({ row, slot, nodes }) =>
				stopOf(row, slot, { ...at, nodes, wording: options }),
			),
		},
	};
}
