import type { Env, EventMark, Header, Reference, Series, TimeTable } from "../data/types";
import { coursesSaid, focusSaid, missingOf, openingOf, summary } from "../describe";
import { plotBox } from "../layout/frame";
import { X_ROOM } from "../marks/axes";
import { endLines } from "../marks/end-labels";
import { bucketTitles } from "../scale/calendar";
import type { AxisRule } from "../scale/value";
import type { Paint, SceneNode } from "../scene/types";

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
	markAt?: (series: Series, index: number) => { x: number; y: number } | undefined;
	/** The width a pointer lights at a bucket, for bars. */
	band?: number;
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
const awayFromEnds = (series: number): Naming => (series > 1 ? "legend" : "none");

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

/** What a chart over time shows, in words. */
function describeTime(
	table: TimeTable,
	at: { what: string; titles: readonly string[]; focusLabels?: readonly string[] },
): string {
	return summary(openingOf(table, at), [
		coursesSaid(table, at.titles),
		focusSaid(at.focusLabels ?? []),
		...missingOf(table),
	]);
}

/** The chart in words, from its plan. */
export function describePlan(plan: TimePlan, env: Env): string {
	return describeTime(plan.table, {
		what: plan.what,
		titles: bucketTitles(plan.table.x, env.locale),
		...(plan.focusLabels === undefined ? {} : { focusLabels: plan.focusLabels }),
	});
}
