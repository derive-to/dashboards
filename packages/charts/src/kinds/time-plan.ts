import type { Env, EventMark, Header, Reference, Series, TimeTable } from "../data/types";
import { coursesSaid, focusSaid, missingOf, openingOf, summary } from "../describe";
import { plotBox } from "../layout/frame";
import { X_ROOM } from "../marks/axes";
import { endLines } from "../marks/end-labels";
import type { AxisRule } from "../scale/value";
import type { Box, HoverColumn, Paint, SceneNode } from "../scene/types";

// What a kind over time hands the shared frame: its plan (the series, their colours, how they
// are named, what the axis must reach) and, once framed, what it painted. Also what is the same
// for every chart over time before it is framed: how its series are named in the room there is
// (`namingOf`, `fitted`), and its summary (`describePlan`).

/** Where the series are named: at their marks' right ends, in a legend above, or nowhere. */
export type Naming = "end" | "legend" | "none";

/** What a chart over time is read against: level lines and marked moments. */
export type TimeNotes = { references?: readonly Reference[]; events?: readonly EventMark[] };

export type TimePlan = {
	/** What the chart is, for its summary: "Line chart". */
	what: string;
	/** The series as drawn: shares, when the chart draws shares. */
	table: TimeTable;
	header: Header;
	notes: TimeNotes;
	/** Each series' colour, in the series' order. */
	paints: readonly Paint[];
	naming: Naming;
	/** The series that are named, by their place; all of them when left out. */
	named?: readonly number[];
	/** The shape a legend's entry shows for a series: a short stroke for a line; a square when left out. */
	swatch?: "line";
	/** The labels of the series kept in colour, when the rest are grey context: said in the summary. */
	focusLabels?: readonly string[];
	/** Every value the axis must reach. */
	values: readonly number[];
	zero: AxisRule["zero"];
	/** Bars take a band each; a line runs edge to edge. */
	bands: boolean;
	/**
	 * The series are stacked, the first at the bottom: a legend and a pointer's list name them
	 * from the top down, as the stack and the names at its end read.
	 */
	stacked?: boolean;
	/** The least room left of the plot, when a kind frames its chart more than once and must not see the plot grow. */
	gutter?: number;
	/** Room a kind keeps over the plot, under the header and any legend, for a key of its own (the ramp of a shade). */
	above?: number;
	/** Sentences the kind adds to the summary, on how its marks stand for the data: buckets drawn several to a column. */
	also?: readonly string[];
	/** The series given and not drawn, in another unit than the first (`inFirstUnit`): named under the chart. */
	left?: readonly HoverColumn[];
	footnote?: string;
	/** What is said beside a bucket's name where a pointer finds it, by the bucket's place: that its column is an average. */
	noteAt?: (bucket: number) => string | undefined;
	/**
	 * What a kind says of one series' value at a bucket in place of the frame's own, by the
	 * bucket's place: the words beside it (its gap to what it is read against), the colour its
	 * mark wears there. Nothing to leave the value as the frame writes it.
	 */
	itemAt?: (series: Series, bucket: number) => { aside?: string; color?: Paint } | undefined;
};

/** What a kind drew in the frame it was given. */
export type Painted = {
	nodes: readonly SceneNode[];
	/** Where a series' name points, by the series' place; nothing for a series with none. */
	labelY: (series: number) => number | undefined;
	/** Where a series' value sits at a bucket: the dot a pointer lights. */
	dotY?: (series: Series, index: number) => number | undefined;
	/**
	 * Where a series' mark stands at a bucket, for a kind whose values at one bucket stand apart
	 * (a column beside others, a segment of a stack): its middle, so a pointer in a mark finds
	 * that mark's value and not its neighbour's.
	 */
	markAt?: (series: Series, index: number) => { x: number; y: number; bounds?: Box } | undefined;
	/** Original bucket indices in a shared column, end exclusive. */
	spanAt?: (i: number) => readonly [number, number] | undefined;
	/** The stretch a pointer lights at a bucket, for bars: by the bucket's place. */
	band?: (bucket: number) => Pick<Box, "x" | "width">;
};

/** A chart narrower than this names its series in a legend: labels beside it would squeeze the plot. */
const NARROW = 400;

/** Whether names at the marks' ends have room: the chart is wide enough, and each has a line. */
function endsFit(count: number, header: Header, env: Env): boolean {
	const plot = plotBox(env, header, { left: 0, right: 0, bottom: X_ROOM });
	return env.width >= NARROW && count <= endLines(plot.height);
}

/** Whether every series has a value at the last place, where it would be named. */
export const reachEnd = (series: readonly Series[]) =>
	series.every((s) => (s.values.at(-1) ?? null) !== null);

/**
 * How a chart names its series when it was not told: at their marks' ends when every one has
 * an end to be named at and a line of room there; else in a legend, which one series alone
 * does not need, since the title names it.
 */
export function namingOf(
	asked: Naming | undefined,
	at: { series: number; named: number; atEnds: boolean; header: Header; env: Env },
): Naming {
	if (asked !== undefined) return asked;
	if (at.atEnds && endsFit(at.named, at.header, at.env)) return "end";
	return awayFromEnds(at.series);
}

/** How series are named when not at their ends: in a legend, which one series alone does not need. */
export const awayFromEnds = (series: number): Naming => (series > 1 ? "legend" : "none");

/** The series that are named, by their place. */
export const namedOf = (plan: TimePlan) => plan.named ?? plan.table.series.map((_s, i) => i);

/**
 * The plan with names at the ends only when they fit there: a chart asked for them with no room
 * (too narrow, or more series than lines beside the plot) names its series in a legend instead.
 */
export function fitted(plan: TimePlan, env: Env): TimePlan {
	if (plan.naming !== "end" || endsFit(namedOf(plan).length, plan.header, env)) return plan;
	return { ...plan, naming: awayFromEnds(plan.table.series.length) };
}

/** The chart in words, from its plan and its buckets' names: what it is, what each series did, and what had no value. */
export function describePlan(plan: TimePlan, titles: readonly string[]): string {
	const { table } = plan;
	return summary(openingOf(table, { what: plan.what, titles }), [
		coursesSaid(table, titles),
		focusSaid(plan.focusLabels ?? []),
		...(plan.also ?? []),
		...missingOf(table),
		...unitLeft(plan.left ?? []),
	]);
}

/** What the summary says of the series in another unit: that they are not drawn here. */
const unitLeft = (left: readonly HoverColumn[]) =>
	left.length === 0
		? []
		: [`${left.map((s) => s.label).join(", ")} in another unit, not drawn on this axis`];

/**
 * A table's series in its first series' unit (`Measure.unit`), and those in another, which its
 * one value axis would read on the wrong scale: those are not drawn, and the chart names them
 * under it (`Scene.left`), as a dashboard tile names a value in a second unit under its chart.
 * The one owner of that rule for every chart over time drawn on one axis.
 */
export function inFirstUnit(table: TimeTable): { table: TimeTable; left: HoverColumn[] } {
	const unit = table.series[0]?.measure.unit;
	const left = table.series
		.filter((s) => s.measure.unit !== unit)
		.map((s) => ({ key: s.key, label: s.label }));
	if (left.length === 0) return { table, left };
	return { table: { ...table, series: table.series.filter((s) => s.measure.unit === unit) }, left };
}
