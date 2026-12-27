import { checkInput, HEADER, keysOf, panelTable } from "../data/clean";
import type { Env, EventMark, Header, Reference, TimeTable, ValueIn } from "../data/types";
import { bare, headerNodes } from "../layout/frame";
import { thinningStep } from "../marks/budget";
import { leftLine, leftOf, leftOut } from "../marks/more";
import { linePoints } from "../marks/series-line";
import { LINE_KEPT } from "../marks/thin";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { layoutOf, naturalOf, type PanelPlace } from "./multiples-layout";
import { type MultiplesAt, panelNodes } from "./multiples-marks";
import { describeMultiples, hoverOf, mergedOf, wordingOf } from "./multiples-words";
import type { Curve } from "./time-chart";

// Small multiples: one small panel per series, all the same size and, by default, all on one
// value axis, so a reader compares the series by their heights without reading a number. Each
// panel is one group of the scene, keyed by its series, holding all it draws: its grid and
// numbers, line, levels, name and value, and the time under it. Only the left column names the
// value ticks and only the lowest panels name the time, since every panel reads against the
// same ones. With `shared: false` each panel has its own axis, names its own ticks, and the
// summary says the panels cannot be compared by height. The panels wear the chart's own colour
// (`slot`): they are named, so colour would tell nothing more. A series that brings its own
// colour keeps it, and Other with none is the quiet grey; a series' own `slot` is not read. The
// panels are read against levels (a goal, an average) as a line chart is. Of the marked moments
// (`events`) a panel shades only the spans, across its plot and unnamed: it has no room for
// their names, and a moment of no length would be a name-less line. The chart asks for a height
// (`Scene.natural`): the one at which every series has a panel at its best shape. Asked only
// for that (`Env.sizing`), it answers with its header and the height, and places no panel.
// Asked for columns (`shape`), each panel draws the columns a column chart draws, standing on
// zero, which is then always on the scale: columns say amount where lines say level. A measure
// that does not add up keeps its lines, since a rate's columns would read as amounts.

/**
 * What small multiples are drawn with. They take the notes a line chart takes. The levels
 * (`references`) are drawn in every panel, and named where a panel names its scale. Of the
 * marked moments (`events`) only the spans are drawn, shaded in every panel and unnamed: a panel
 * has no room for their names.
 */
export type MultiplesOptions = Header & {
	/** The levels every panel is read against: a goal, an average. */
	references?: readonly Reference[];
	/** Marked moments: each span (`to`) is shaded in every panel; a moment of no length is not drawn. */
	events?: readonly EventMark[];
	curve?: Curve;
	/** One value axis for every panel (the default), or each its own. */
	shared?: boolean;
	/** How many panels across; from the width when left out. */
	across?: number;
	/** Keep zero on the axis even when the values sit far above it. */
	zero?: boolean;
	/**
	 * The palette place of the colour every panel wears; a series' own `slot` is not read. A
	 * series that brings its own `color` keeps it, and Other with none is grey.
	 */
	slot?: number;
	/** What each panel draws: a line (as today) or columns standing on zero. */
	shape?: "line" | "columns";
	/**
	 * What each panel's head says beside its name: the series' last value (the default), or the
	 * total of its values. A measure that does not add up says its last value either way.
	 */
	says?: "last" | "total";
};

/** How wide panels' washed lines are thinned in: those one above another share a pixel column. */
const stepOf = (panels: readonly PanelPlace[], buckets: number): number =>
	thinningStep(
		new Set(panels.map((panel) => panel.plot.y)).size *
			Math.max(...panels.map((panel) => linePoints(panel.series, true))),
		LINE_KEPT,
		buckets / Math.max(1, Math.min(...panels.map((panel) => panel.plot.width))),
	);

/** A scene with the height it asks for, when it asks for one. */
const asking = (scene: Scene, natural: number | undefined): Scene =>
	natural === undefined ? scene : { ...scene, natural };

/** The keys multiplesChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<MultiplesOptions>({
	...HEADER,
	references: true,
	events: true,
	curve: true,
	shared: true,
	across: true,
	zero: true,
	slot: true,
	shape: true,
	says: true,
});

/** The shapes a panel may be asked to draw, and what its head may say: any other is refused. */
const CHOICES = { shape: ["line", "columns"], says: ["last", "total"] } as const;

/** Small multiples of series over time: one panel each, on one axis unless told otherwise. */
export function multiplesChart(
	given: TimeTable<ValueIn>,
	options: MultiplesOptions,
	env: Env,
): Scene {
	const table = panelTable(
		checkInput({ what: "table", data: given }, options, env, { known: KEYS, choices: CHOICES }),
	);
	if (env.sizing === true) return asking(bare(env, options, ""), naturalOf(table, options, env));
	const { panels, plot, moreY, natural } = layoutOf(table, options, env);
	// Columns that hold several buckets say so: in the summary, and in a line under the chart.
	const merged = mergedOf(panels, table.x, env);
	const summary = describeMultiples(table, {
		...wordingOf(table, options, env),
		...(merged.also === undefined ? {} : { also: merged.also }),
		shown: panels.length,
	});
	if (panels.length === 0) return asking(bare(env, options, summary), natural);
	const left = leftOut(
		table.series,
		panels.map((panel) => panel.series),
	);
	const at: MultiplesAt = {
		x: table.x,
		curve: options.curve ?? "straight",
		references: options.references ?? [],
		totals: options.says === "total",
		spans: (options.events ?? []).filter((event) => event.to !== undefined),
		own: seriesPaint(options.slot ?? 0),
		env,
		step: stepOf(panels, table.x.buckets.length),
	};
	return {
		width: env.width,
		height: env.height,
		plot,
		...(natural === undefined ? {} : { natural }),
		summary,
		...(merged.footnote === undefined ? {} : { footnote: merged.footnote }),
		...leftOf(left),
		nodes: [
			...headerNodes(env, options),
			...panels.flatMap((panel) => panelNodes(panel, at)),
			...leftLine(left, { y: moreY, width: env.width, env }),
		],
		hover: hoverOf(table, panels, at),
	};
}
