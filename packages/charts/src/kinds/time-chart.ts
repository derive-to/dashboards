import type { Env } from "../data/types";
import { bare } from "../layout/frame";
import { X_ROOM, zeroLine } from "../marks/axes";
import { leftLine, leftOf, MORE_ROOM } from "../marks/more";
import { bucketTitles } from "../scale/calendar";
import type { Scene } from "../scene/types";
import { endNames, type Framed, framedOrNone } from "./time-frame";
import { notesOf } from "./time-notes";
import { describePlan, type Painted, type TimePlan } from "./time-plan";
import { anyValueIn, type TimePlot } from "./time-plot";
import { timeStops } from "./time-stops";

// The one door into the frame of a chart over time: a kind takes what it needs from here, as
// a chart of rows does from `row-chart.ts`.
export type { Curve } from "../marks/lines";
export type { Framed } from "./time-frame";
export {
	inFirstUnit,
	type Naming,
	namingOf,
	type Painted,
	reachEnd,
	type TimeNotes,
	type TimePlan,
} from "./time-plan";
export { anyValueIn, END_ROOM, type TimePlot, valuesOf } from "./time-plot";
export { timeStops } from "./time-stops";

// Every chart over time is put together the same way: name the series (at their marks' ends
// when there is room, else in a legend), measure the room the names need, frame the plot, draw
// the marks, then lay the notes and names over them. A kind says what it draws; this does the rest.

/** What a kind paints in the frame it is given. */
type Paints = (frame: TimePlot) => Painted;

/** The frame a plan is drawn in; nothing with no value to draw, or no room for a plot. */
export const framedOf = (plan: TimePlan, env: Env): Framed | undefined =>
	anyValueIn(plan.table) ? framedOrNone(plan, env) : undefined;

/** A chart over time: the frame, what the kind paints in it, and the notes and names over that. */
export const timeChart = (given: TimePlan, env: Env, paint: Paints): Scene =>
	framedChart(given, env, { room: framedOf(given, env), paint });

/**
 * A chart over time in a frame already made for its plan (`framedOf`): for a kind that frames
 * its chart itself to settle what it draws (columns of several buckets), so the chart is not
 * framed a second time.
 */
export function framedChart(
	given: TimePlan,
	env: Env,
	how: { room: Framed | undefined; paint: Paints },
): Scene {
	// A bucket's whole name is written once: the summary and the tooltips say the same.
	const titles = bucketTitles(given.table.x, env.locale);
	const summary = describePlan(given, titles);
	// With no value to draw, or no room for a plot, the chart is its header and its words.
	const { room } = how;
	const left = given.left ?? [];
	if (room === undefined) return bare(env, given.header, summary);
	const { plan, frame, legend } = room;
	const painted = how.paint(frame);
	const { plot, place } = frame;
	const notes = notesOf(plan, frame, { env, painted });
	return {
		width: env.width,
		height: env.height,
		plot,
		summary,
		...(plan.footnote === undefined ? {} : { footnote: plan.footnote }),
		...leftOf(left),
		nodes: [
			...frame.base,
			...(legend === undefined ? [] : legend.nodes),
			...notes.moments.lines,
			...painted.nodes,
			...zeroLine(frame.axis, { plot, place }),
			...notes.levels.lines,
			...notes.levels.names,
			...notes.moments.names,
			...endNames(room, painted, env),
			...leftLine(left, {
				y: plot.y + plot.height + X_ROOM + MORE_ROOM / 2,
				width: env.width,
				env,
			}),
		],
		hover: {
			snap: "x",
			columns: plan.table.series.map(({ key, label }) => ({ key, label })),
			stops: timeStops(plan.table, env, {
				plot,
				center: frame.time.center,
				titles,
				paints: plan.paints,
				noteAt: plan.noteAt,
				itemAt: plan.itemAt,
				topFirst: plan.stacked,
				...(painted.dotY === undefined ? {} : { y: painted.dotY }),
				...(painted.markAt === undefined ? {} : { markAt: painted.markAt }),
				...(painted.spanAt === undefined ? {} : { spanAt: painted.spanAt }),
				...(painted.band === undefined ? {} : { band: painted.band }),
			}),
		},
	};
}
