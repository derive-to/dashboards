import { cleanTable } from "../data/clean";
import type { Env, Header, Series, TimeTable } from "../data/types";
import { addsUp, asShares, type Span, stacked } from "../layout/stack";
import { type At, bandPath, broken, type Curve, linePath } from "../marks/lines";
import { running } from "../scale/time";
import type { Box, Paint, Scene, SceneNode } from "../scene/types";
import { paintsOf, SURFACE } from "../theme";
import { columnChart } from "./columns";
import { type LineOptions, lineChart } from "./line";
import { endsFit, type Naming, type Painted, type TimePlot, timeChart } from "./time-chart";

// Values over time as stacked bands: how a whole is made up, and how that changes. Each band
// is named at its right end. Only values that add up are stacked; asked to stack a rate, this
// draws lines instead, since a rate on top of a rate is a height that means nothing.

export type AreaOptions = Header & {
	/** Each band as its share of the whole, the stack filling the plot. */
	share?: boolean;
	curve?: Curve;
	labels?: Naming;
};

type Bands = { tops: At[][]; bottoms: At[][] };

/** Each series' upper and lower edge, place for place. */
function bandsOf(spans: readonly (readonly (Span | undefined)[])[], frame: TimePlot): Bands {
	const edge = (pick: (span: Span) => number) =>
		spans.map((row) =>
			row.map(
				(span, i): At =>
					span === undefined ? undefined : { x: frame.time.center(i), y: frame.place(pick(span)) },
			),
		);
	return { tops: edge((span) => span.to), bottoms: edge((span) => span.from) };
}

/** The bands, each with a hair of surface along its upper edge to part it from the next. */
function bandNodes(bands: Bands, look: BandLook): SceneNode[] {
	// A band stops where the data skips a bucket, as a line does.
	const gapped = (points: readonly At[]) => broken(points, look.buckets);
	return bands.tops.flatMap((top, s): SceneNode[] => [
		{
			kind: "path",
			part: "band",
			key: String(s),
			d: bandPath(gapped(top), gapped(bands.bottoms[s] ?? []), look.curve),
			fill: look.paints[s] ?? "",
			fillOpacity: 0.9,
		},
		{
			kind: "path",
			part: "edge",
			d: linePath(gapped(top), look.curve),
			stroke: SURFACE,
			strokeWidth: 1.25,
		},
	]);
}

type BandLook = { paints: readonly Paint[]; curve: Curve; buckets: TimePlot["buckets"] };

/**
 * The bands in two parts when the last period is still running: what is final, and the last
 * step, drawn faint so an unfinished value does not read as a fall.
 */
function settledAndOpen(nodes: SceneNode[], frame: TimePlot): SceneNode[] {
	const last = frame.buckets.length - 1;
	if (last < 1 || !running(frame.buckets[last])) return nodes;
	const { plot } = frame;
	const cut = frame.time.center(last - 1);
	const tall = { y: plot.y - 4, height: plot.height + 8 };
	const settled: Box = { x: plot.x - 2, width: cut - plot.x + 2, ...tall };
	const open: Box = { x: cut, width: plot.x + plot.width - cut + 2, ...tall };
	return [
		{ kind: "group", part: "settled", clip: settled, children: nodes },
		{ kind: "group", part: "open", clip: open, opacity: 0.45, children: nodes },
	];
}

/** The stacked bands, each named at the middle of its right end. */
function bandsIn(
	frame: TimePlot,
	series: readonly Series[],
	look: { paints: readonly Paint[]; curve: Curve },
): Painted {
	const spans = stacked(
		series.map((s) => s.values),
		frame.buckets.length,
	);
	const bands = bandsOf(spans, frame);
	return {
		nodes: settledAndOpen(bandNodes(bands, { ...look, buckets: frame.buckets }), frame),
		labelY: (s) => {
			const top = bands.tops[s]?.at(-1);
			const bottom = bands.bottoms[s]?.at(-1);
			return top === undefined || bottom === undefined ? undefined : (top.y + bottom.y) / 2;
		},
		dotY: (one, i) => bands.tops[series.indexOf(one)]?.[i]?.y,
	};
}

/** Whether every series has a value at the last place, where its band would be named. */
const reachEnd = (series: readonly Series[]) =>
	series.every((s) => (s.values.at(-1) ?? null) !== null);

/** The options a line chart shares with this one. */
function asLines(options: AreaOptions): LineOptions {
	const { share: _share, ...rest } = options;
	return rest;
}

/** A stacked area chart of series over time. */
export function areaChart(given: TimeTable, options: AreaOptions, env: Env): Scene {
	const table = cleanTable(given);
	if (!addsUp(table.series)) return lineChart(table, asLines(options), env);
	// One period has no course to draw: it is a column.
	if (table.x.buckets.length < 2)
		return columnChart(
			table,
			{ ...asLines(options), ...(options.share === true ? { arrange: "share" as const } : {}) },
			env,
		);
	const places = table.x.buckets.length;
	const series =
		options.share === true ? asShares(table.series, places, env.locale) : [...table.series];
	const paints = paintsOf(series);
	const spans = stacked(
		series.map((s) => s.values),
		places,
	);
	return timeChart(
		{
			what: "Stacked area chart",
			table: { x: table.x, series },
			header: options,
			notes: {},
			paints,
			naming:
				options.labels ??
				(reachEnd(series) && endsFit(series.length, options, env) ? "end" : "legend"),
			values: spans.flat().flatMap((span) => (span === undefined ? [] : [span.to])),
			zero: "always",
			bands: false,
		},
		env,
		(frame) => bandsIn(frame, series, { paints, curve: options.curve ?? "straight" }),
	);
}
