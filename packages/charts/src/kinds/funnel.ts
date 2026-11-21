import { checkInput, HEADER, keysOf } from "../data/clean";
import { percentText } from "../data/format";
import type { Env, Header, Measure, ValueIn } from "../data/types";
import { bare, headerNodes } from "../layout/frame";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { cleaned, flowOf, type FunnelStep as Given } from "./funnel-data";
import { layoutOf, rowRule } from "./funnel-layout";
import { type FunnelAt, rateNodes, ratesWritten, rowNodes } from "./funnel-marks";
import { describeFunnel, stopOf } from "./funnel-words";
import { hasRoom, leftOf, leftOut, rowsMore, rowsZero, sizingOf, wantsOf } from "./row-chart";

// A funnel as honest lengths: one bar per step, every bar starting at the same edge, its length
// the step's value on a scale from zero. Behind each bar, a pale bar as long as the step before
// it, so what this step lost is the pale remainder. Between two rows, the share that went on;
// the step that loses the most is marked, in colour and in words. When the steps do not all
// fit, the last ones are left out and a line under the rest says how many.

/** A step of a funnel as a host gives it: its value a number, decimal text, or null. */
export type FunnelStep<V extends ValueIn = ValueIn> = Given<V>;

export type FunnelOptions = Header & {
	measure: Measure;
	/** The palette place of the bars' colour. */
	slot?: number;
};

/** The keys funnelChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<FunnelOptions>({ ...HEADER, measure: true, slot: true });

/** A funnel of steps in order, each read against the first and the one before it. */
export function funnelChart(given: readonly FunnelStep[], options: FunnelOptions, env: Env): Scene {
	checkInput({ what: "steps", data: given }, options, env, { known: KEYS, needs: ["measure"] });
	const { measure } = options;
	const steps = cleaned(given, measure);
	if (env.sizing === true) {
		const drawn = steps.some((step) => step.value !== null);
		return sizingOf(env, rowRule(options), { count: steps.length, drawn });
	}
	const percent = percentText(env.locale);
	const flow = flowOf(
		steps.map((s) => s.value),
		{ measure, percent },
	);
	const layout = layoutOf(steps, options, env);
	const { frame, kept, plot } = layout;
	// With nothing to draw, or no room for a row, the chart is its header and its words, and
	// says of its rows only how many it was given.
	const roomy = hasRoom(frame, layout.reach, layout.drawn);
	const summary = describeFunnel(
		{ steps, flow },
		{ measure, percent, shown: roomy ? kept.length : 0 },
	);
	if (!roomy) return bare(env, options, summary);
	const own = seriesPaint(options.slot ?? 0);
	const drawn = { layout, flow, own, measure, percent, env };
	const at: FunnelAt = { ...drawn, rates: ratesWritten(drawn) };
	const placed = kept.map((step, slot) => ({ step, slot, nodes: rowNodes(step, slot, at) }));
	const left = leftOut(steps, kept);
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
			...placed.flatMap(({ slot, nodes }) => [...rateNodes(slot, at), ...nodes]),
			...rowsZero(
				placed.map(({ slot }) => slot),
				{ frame, x: layout.x, plot },
			),
			...rowsMore(left, { frame, env }),
		],
		hover: {
			snap: "y",
			stops: placed.map(({ step, slot, nodes }) => stopOf(step, slot, { ...at, nodes })),
		},
	};
}
