import { checkInput, HEADER, keysOf } from "../data/clean";
import { ChartInputError } from "../data/input-error";
import type { Env, Header, Reference, ValueIn } from "../data/types";
import { wordsOf } from "../data/words";
import { bare, headerNodes, whyBare } from "../layout/frame";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import {
	anyValue,
	cleaned,
	type GivenInterval as Given,
	type IntervalSort,
	ordered,
} from "./interval-data";
import { layoutOf, rowRule } from "./interval-layout";
import { axisNodes, type IntervalAt, lineNodes, rowNodes } from "./interval-marks";
import { describeInterval, footnoteOf, stopOf, type Wording } from "./interval-words";
import { hasRoom, leftOf, leftOut, rowsMore, sizingOf, wantsOf } from "./row-chart";

// An interval chart: one row per estimate, lying down like ranked bars so every name has room.
// The estimate is a dot, and the thin pale band it sits on runs from the interval's low to its
// high: the span is how unsure the estimate is. Given a line to judge by, the chart answers one
// more question, whether each row is clear of it: a row is coloured only when its whole interval
// is, and one that crosses the line is grey and called not settled. It compares each row with
// the line, not rows with each other, so it names no highest and no lowest. A row with an
// estimate and no interval draws its dot alone and is not judged; a row with no estimate draws
// nothing, and both are counted in the summary.

export type { IntervalSort } from "./interval-data";

/** A row of an interval chart as a host gives it: its estimate and each end a number, decimal text, or null. */
export type IntervalRow<V extends ValueIn = ValueIn> = Given<V>;

/** An interval chart's words (its measure, the name of its span, the line it is judged by), and how it is drawn. */
export type IntervalOptions = Header &
	Wording & {
		/** In the order given (the default), or by estimate, largest first. Other is last either way. */
		sort?: IntervalSort;
		/** The palette place of the chart's own colour: a whole number from 0 to 5. */
		slot?: number;
	};

/** The keys intervalChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<IntervalOptions>({
	...HEADER,
	measure: true,
	intervalLabel: true,
	reference: true,
	sort: true,
	slot: true,
});

/** The orders an interval chart takes: it has no change to sort by. */
const CHOICES = { sort: ["given", "value"] } as const;

/** Refuses a line at a value that is not finite: no interval can be clear of it, or cross it. */
function refuseUnplaced(reference: Reference | undefined): void {
	if (reference !== undefined && !Number.isFinite(reference.value))
		throw new ChartInputError("reference.value", "Expected a finite number.");
}

/** Each estimate as a dot on the interval it lies in, read against a line when given one. */
export function intervalChart(
	rows: readonly IntervalRow[],
	options: IntervalOptions,
	env: Env,
): Scene {
	checkInput({ what: "intervals", data: rows }, options, env, {
		known: KEYS,
		needs: ["measure", "intervalLabel"],
		choices: CHOICES,
		slot: true,
	});
	refuseUnplaced(options.reference);
	const all = ordered(cleaned(rows, options.measure), options.sort ?? "given");
	if (env.sizing === true)
		return sizingOf(env, rowRule(options), { count: all.length, drawn: anyValue(all) });
	const words = wordsOf(env);
	const layout = layoutOf(all, options, { words, env });
	const { frame, plot, kept } = layout;
	// With nothing to draw, or no room for a row across or down, the chart is its header and why,
	// and says of its rows only how many it was given.
	const roomy = hasRoom(frame, layout.reach, layout.drawn);
	const summary = describeInterval(all, { ...options, shown: roomy ? kept.length : 0 });
	if (!roomy) {
		const has = { rows: rows.length > 0, values: layout.drawn };
		return bare(env, options, summary, whyBare(has, words));
	}
	const at: IntervalAt = {
		frame,
		x: layout.x,
		written: layout.written,
		column: layout.column,
		sided: layout.sided,
		measure: options.measure,
		reference: options.reference,
		own: seriesPaint(options.slot ?? 0),
		words,
		env,
	};
	const placed = kept.map((row, slot) => ({ row, slot, nodes: rowNodes(row, slot, at) }));
	const left = leftOut(all, kept);
	const line = lineNodes(layout, at);
	return {
		width: env.width,
		height: env.height,
		plot,
		natural: frame.natural,
		summary,
		...footnoteOf(kept, { ...options, words }),
		...leftOf(left),
		...wantsOf(frame),
		nodes: [
			...headerNodes(env, options),
			...axisNodes(layout, at),
			...line.line,
			...placed.flatMap(({ nodes }) => nodes),
			...line.name,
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
