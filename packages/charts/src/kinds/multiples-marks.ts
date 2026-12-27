import type { Env, EventMark, Reference, Series, TimeX } from "../data/types";
import { tickUnder, valueGrid, zeroLine, zeroOn } from "../marks/axes";
import { alongLine, levelNotes, marked } from "../marks/notes";
import { pointsOf, seriesLine } from "../marks/series-line";
import type { Paint, SceneNode } from "../scene/types";
import { MUTED, ownPaint } from "../theme";
import { columnAt, groupedBars, mergedTargets } from "./columns-marks";
import { headNodes } from "./multiples-head";
import type { PanelPlace } from "./multiples-layout";
import type { Curve, Painted, TimePlot } from "./time-chart";

// One panel of small multiples: the series' name and last value over a small plot, its grid,
// its line with a wash under it, the levels it is read against, and the time under it. The
// whole panel is one group of the scene, the series' (`part: "series"`, keyed by the series):
// its grid, numbers, line, levels, name, value and time are all its children, so what belongs to
// one panel can be told from the next panel's. Which panels name the value ticks and the time is
// the grid's choice; a panel only draws what it is told to. A panel of columns draws, in place
// of its line and wash, the columns a column chart draws: standing on zero, the period still
// running faint, a loss hanging below, and several buckets to a column where there are more
// buckets than pixels.

/**
 * What every panel is drawn with: the time, the curve, the levels, and the chart's own colour,
 * which every panel wears unless its series brings a colour or is Other.
 */
export type MultiplesAt = {
	x: TimeX;
	curve: Curve;
	references: readonly Reference[];
	/** The marked spans every panel shades, unnamed. */
	spans: readonly EventMark[];
	own: Paint;
	env: Env;
	/** Whether each head says its series' total in place of its last value, where it adds up. */
	totals: boolean;
	/** How many pixels wide a panel's line is thinned in: the mark budget's say (`marks/budget.ts`). */
	step: number;
};

/**
 * A panel's colour: the chart's own, since each panel is named and colour would tell nothing
 * more; a series that brings its own colour keeps it, and Other with none is the quiet grey. A
 * series' `slot` is not read.
 */
export const colorOf = (series: Series, at: Pick<MultiplesAt, "own">): Paint =>
	ownPaint(series) ?? at.own;

/**
 * The places along a panel's line, its points as it is drawn: what a level's name keeps clear of
 * where it can. A panel of columns draws no line, and gives none.
 */
const traced = ({ series, place, time, bars }: PanelPlace, look: MultiplesAt) =>
	bars === undefined
		? alongLine(pointsOf(series.values, { buckets: look.x.buckets, center: time.center, place }))
		: [];

/**
 * The time under a panel, as the shared end ticks name it. Two ends are set from the plot's
 * edges inward, where the end ticks hold them: the panels' time axes stand in one row, and a
 * row of centred ticks reads as one axis, on which the same day under two panels would be a
 * number written twice.
 */
function timeLabels(at: PanelPlace): SceneNode[] {
	const { plot, times } = at;
	const [first, last] = times;
	if (first === undefined || last === undefined) return times.map((t) => tickUnder(t, plot));
	return [
		tickUnder({ x: plot.x, text: first.text }, plot, "start"),
		tickUnder({ x: plot.x + plot.width, text: last.text }, plot, "end"),
	];
}

/**
 * The levels the panel is read against: a dashed line each, with its name where that fits,
 * clear of the panel's line where it can be.
 */
function levels(at: PanelPlace, look: MultiplesAt) {
	const room = { plot: at.plot, measure: look.env.measure, lines: traced(at, look) };
	const notes = levelNotes(
		look.references,
		{ place: at.place, text: at.series.measure.text },
		room,
	);
	return marked(notes, room);
}

/**
 * A panel's columns, when it draws columns: the column chart's own marks in the panel's plot, on
 * the panel's scale, with where each bucket's column stands, for a pointer. Nothing for a panel
 * that draws a line.
 */
export function barsOf(at: PanelPlace, look: Pick<MultiplesAt, "x" | "own">): Painted | undefined {
	if (at.bars === undefined) return undefined;
	const { merge, drawn } = at.bars;
	const frame: TimePlot = {
		buckets: look.x.buckets,
		plot: at.plot,
		axis: at.axis,
		place: at.place,
		time: at.time,
		base: [],
	};
	const columns = columnAt(frame, [colorOf(at.series, look)], { given: [at.series], merge });
	return mergedTargets(groupedBars(drawn.series, columns), merge);
}

/** A panel's line, with a wash under it down to zero when zero is on its scale. */
function lineOf(at: PanelPlace, look: MultiplesAt): SceneNode[] {
	const { place, series } = at;
	const base = zeroOn(at.axis, place);
	return seriesLine(
		series,
		{ buckets: look.x.buckets, center: at.time.center, place, step: look.step },
		{
			color: colorOf(series, look),
			curve: look.curve,
			...(base === undefined ? {} : { washTo: base }),
		},
	);
}

/** The panel's shade of each marked span, under its line, clipped to its plot. */
function spanBands(at: PanelPlace, look: MultiplesAt): SceneNode[] {
	const { plot } = at;
	return look.spans.flatMap((event) => {
		const ends = [at.time.at(event.at), at.time.at(event.to ?? event.at)];
		const x = Math.max(plot.x, Math.min(...ends));
		const right = Math.min(plot.x + plot.width, Math.max(...ends));
		if (right <= x) return [];
		return [
			{
				kind: "rect" as const,
				part: "event" as const,
				x,
				y: plot.y,
				width: right - x,
				height: plot.height,
				fill: { tint: MUTED, strength: 0.12 },
			},
		];
	});
}

/**
 * A panel: its grid (with its numbers when it names them), line and wash or columns, levels,
 * name, value and time. All of it is one group, the series': a panel is a series in a frame of
 * its own.
 */
export function panelNodes(at: PanelPlace, look: MultiplesAt): SceneNode[] {
	const { plot, place, series } = at;
	const grid = valueGrid(at.axis, { plot, place, reads: series.measure, numbers: at.ticks });
	const notes = levels(at, look);
	const children = [
		...grid,
		...spanBands(at, look),
		...(barsOf(at, look)?.nodes ?? lineOf(at, look)),
		...zeroLine(at.axis, { plot, place }),
		...notes.lines,
		// A level's name is the same in every panel: it is said where the scale is said.
		...(at.ticks ? notes.names : []),
		...headNodes(at, { env: look.env, buckets: look.x.buckets, totals: look.totals }),
		...timeLabels(at),
	];
	return [{ kind: "group", part: "series", key: series.key, children }];
}
