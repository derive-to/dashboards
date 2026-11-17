import {
	ENGLISH,
	type Env,
	type EventMark,
	type Header,
	type Reference,
	type Series,
	type TimeTable,
} from "../data/types";
import { describeTime } from "../describe";
import { timeStops } from "../hover";
import { headerHeight } from "../layout/frame";
import { zeroLine } from "../marks/axes";
import { type EndLabel, endLabels, endRoom } from "../marks/end-labels";
import { type Legend, legend } from "../marks/legend";
import { eventLines, referenceLines } from "../marks/notes";
import type { Paint, Scene, SceneNode } from "../scene/types";
import { type TimePlot, timePlot } from "./time-plot";

export type { TimePlot } from "./time-plot";

// Every chart over time is put together the same way: name the series (at their marks' ends
// when there is room, else in a legend), measure the room the names need, frame the plot, draw
// the marks, then lay the notes and names over them. A kind says what it draws; this does the rest.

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
	/** Every value the axis must reach. */
	values: readonly number[];
	zero: "always" | "near";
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
	/** The width a pointer lights at a bucket, for bars. */
	band?: number;
};

const NARROW = 400;
const LABEL_LINE = 16;

/** Whether names at the marks' ends have room: the chart is wide enough, and each has a line. */
export function endsFit(count: number, header: Header, env: Env): boolean {
	const lines = Math.floor((env.height - headerHeight(header) - 40) / LABEL_LINE);
	return env.width >= NARROW && count <= lines;
}

const namedOf = (plan: TimePlan) => plan.named ?? plan.table.series.map((_s, i) => i);

/** The name beside each named series' end: the series (when there are several) and its last value. */
function labelsOf(plan: TimePlan, painted?: Painted): EndLabel[] {
	const several = plan.table.series.length > 1;
	return namedOf(plan).flatMap((i): EndLabel[] => {
		const series = plan.table.series[i];
		const value = series?.values.findLast((v) => v !== null) ?? null;
		const y = painted === undefined ? 0 : painted.labelY(i);
		if (series === undefined || value === null || y === undefined) return [];
		const name = several ? { name: series.label } : {};
		return [
			{
				key: series.key,
				value: series.measure.text(value),
				color: plan.paints[i] ?? "",
				y,
				...name,
			},
		];
	});
}

/** The legend over the plot, when that is how the series are named. */
function legendOf(plan: TimePlan, env: Env): Legend | undefined {
	if (plan.naming !== "legend") return undefined;
	const items = namedOf(plan).flatMap((i) => {
		const series = plan.table.series[i];
		return series === undefined
			? []
			: [{ key: series.key, label: series.label, color: plan.paints[i] ?? "" }];
	});
	return legend(items, {
		x: 0,
		y: headerHeight(plan.header),
		width: env.width,
		measure: env.measure,
	});
}

/** The plot's frame, with room above for a legend and to the right for names. */
function frameOf(plan: TimePlan, env: Env, room: { top: number; right: number }): TimePlot {
	const references = plan.notes.references ?? [];
	return timePlot(plan.table, env, {
		header: plan.header,
		values: [...plan.values, ...references.map((r) => r.value)],
		zero: plan.zero,
		bands: plan.bands,
		...room,
	});
}

/**
 * The plan with names at the ends only when they fit there: a chart asked for them with no room
 * (too narrow, or more series than lines beside the plot) names its series in a legend instead.
 */
function fitted(plan: TimePlan, env: Env): TimePlan {
	if (plan.naming !== "end" || endsFit(namedOf(plan).length, plan.header, env)) return plan;
	return { ...plan, naming: plan.table.series.length > 1 ? "legend" : "none" };
}

/** A chart over time: the frame, what the kind paints in it, and the notes and names over that. */
export function timeChart(given: TimePlan, env: Env, paint: (frame: TimePlot) => Painted): Scene {
	const plan = fitted(given, env);
	const key = legendOf(plan, env);
	const ends = plan.naming === "end";
	const right = ends ? endRoom(labelsOf(plan), { measure: env.measure, most: env.width * 0.4 }) : 6;
	const frame = frameOf(plan, env, { top: key === undefined ? 0 : key.height, right });
	const painted = paint(frame);
	const { plot, place } = frame;
	const [first] = plan.table.series;
	const names = ends
		? endLabels(labelsOf(plan, painted), { plot, room: right, measure: env.measure })
		: [];
	return {
		width: env.width,
		height: env.height,
		plot,
		summary: describeTime(plan.table, {
			what: plan.what,
			titles: frame.titles,
			soFar: (env.words ?? ENGLISH).soFar,
		}),
		nodes: [
			...frame.base,
			...(key === undefined ? [] : key.nodes),
			...eventLines(plan.notes.events ?? [], { plot, x: frame.time.at }),
			...painted.nodes,
			...zeroLine(frame.axis, { plot, place }),
			...referenceLines(plan.notes.references ?? [], {
				plot,
				place,
				text: first === undefined ? String : first.measure.text,
			}),
			...names,
		],
		hover: {
			snap: "x",
			stops: timeStops(plan.table, env, {
				plot,
				center: frame.time.center,
				titles: frame.titles,
				paints: plan.paints,
				y: painted.dotY,
				band: painted.band,
			}),
		},
	};
}
