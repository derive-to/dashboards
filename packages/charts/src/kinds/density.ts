import { checkInput, HEADER, keysOf } from "../data/clean";
import { percentText } from "../data/format";
import { ChartInputError } from "../data/input-error";
import type { Env, Header, Measure, Reference, ValueIn } from "../data/types";
import { wordsOf } from "../data/words";
import { bare, headerNodes, whyBare } from "../layout/frame";
import type { Scene } from "../scene/types";
import { readOf } from "./density-data";
import { layoutOf } from "./density-layout";
import { type DensityAt, densityNodes, groupPaints } from "./density-marks";
import { describeDensity, footnoteOf, stopsOf } from "./density-words";
import type { SwarmPoint } from "./swarm-data";

// How the values of two or three groups are spread, one over the other: deal size for won and
// lost, response time for two teams. All groups share one set of even bands along the measure,
// cut as a histogram cuts its bins. Each group's curve is a smooth line through its share of
// its own values in each band, over a pale fill, so groups of different sizes compare by shape;
// its count is written with its name. There is no kernel and no bandwidth: the curve is drawn
// from the very shares a pointer is told, band by band, and never bulges past them. Nothing is
// numbered up the side. A dashed line marks each group's median. A group of fewer than thirty
// values gets no curve, only its median, and the chart says so under the plot. More than three
// groups read better as a swarm with a curve a row: here, past three, the smallest are lines
// with no fill.

export type DensityOptions = Header & {
	measure: Measure;
	/** Named cut-offs, drawn upright: `{ value: 20, label: "Solid" }`. */
	references?: readonly Reference[];
	/**
	 * The palette place of the first group's colour, the groups after it taking the places after
	 * it in the order given: a whole number from 0 to 5.
	 */
	slot?: number;
};

/** The keys densityChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<DensityOptions>({ ...HEADER, measure: true, references: true, slot: true });

/**
 * Refuses cut-offs given for two axes, as a scatter takes them: the checks every kind shares let
 * that form by, and a density chart has one axis, so its cut-offs are a list.
 */
function refuseAxes(references: unknown) {
	if (references === undefined || Array.isArray(references)) return;
	throw new ChartInputError(
		"references",
		"Expected a list of cut-offs, each { value, label }: a density chart has one axis.",
	);
}

/** A density chart of a swarm's points: how each group's values are spread along one measure. */
export function densityChart(
	points: readonly SwarmPoint<ValueIn>[],
	options: DensityOptions,
	env: Env,
): Scene {
	const checked = checkInput({ what: "swarm", data: points }, options, env, {
		known: KEYS,
		needs: ["measure"],
		slot: true,
	});
	refuseAxes(options.references);
	const words = wordsOf(env);
	const read = readOf(checked, words.swarm.ungrouped);
	const paints = groupPaints(read, options.slot ?? 0);
	const layout = layoutOf(read, { ...options, paints }, { words, env });
	const at: DensityAt = {
		layout,
		measure: options.measure,
		paints,
		grouped: read.grouped,
		missing: read.given - read.all.length,
		percent: percentText(env.locale),
		words,
		env,
	};
	// Curves and medians are drawn when there is a value to count and the plot has room for them.
	const roomy = layout.roomy && read.all.length > 0;
	const stops = roomy ? stopsOf(at) : [];
	const summary = describeDensity(
		{ read, spread: layout.spread },
		{ measure: at.measure, percent: at.percent, shown: stops.length },
	);
	const has = { rows: points.length > 0, values: read.all.length > 0 };
	if (!roomy) return bare(env, options, summary, whyBare(has, words));
	const footnote = footnoteOf(at, stops.length);
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		summary,
		...(footnote === undefined ? {} : { footnote }),
		nodes: [...headerNodes(env, options), ...densityNodes(at, options.references)],
		hover: { snap: "x", stops },
	};
}
