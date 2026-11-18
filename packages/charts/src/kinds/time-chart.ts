import type { Env } from "../data/types";
import { bare } from "../layout/frame";
import { zeroLine } from "../marks/axes";
import type { Scene } from "../scene/types";
import { endNames, framedOrNone } from "./time-frame";
import { notesOf } from "./time-notes";
import { describePlan, type Painted, type TimePlan } from "./time-plan";
import { anyValueIn, type TimePlot } from "./time-plot";
import { timeStops } from "./time-stops";

// The one door into the frame of a chart over time: a kind takes what it needs from here, as
// a chart of rows does from `row-chart.ts`.
export type { Curve } from "../marks/lines";
export {
	type Naming,
	namingOf,
	type Painted,
	reachEnd,
	type TimeNotes,
} from "./time-plan";
export { anyValueIn, END_ROOM, type TimePlot, valuesOf } from "./time-plot";
export { timeStops } from "./time-stops";

// Every chart over time is put together the same way: name the series (at their marks' ends
// when there is room, else in a legend), measure the room the names need, frame the plot, draw
// the marks, then lay the notes and names over them. A kind says what it draws; this does the rest.

/** A chart over time: the frame, what the kind paints in it, and the notes and names over that. */
export function timeChart(given: TimePlan, env: Env, paint: (frame: TimePlot) => Painted): Scene {
	const summary = describePlan(given, env);
	// With no value to draw, or no room for a plot, the chart is its header and its words.
	const drawn = anyValueIn(given.table);
	const room = drawn ? framedOrNone(given, env) : undefined;
	if (room === undefined) return bare(env, given.header, summary);
	const { plan, frame, legend } = room;
	const painted = paint(frame);
	const { plot, place } = frame;
	const notes = notesOf(plan, frame, { env, painted });
	return {
		width: env.width,
		height: env.height,
		plot,
		summary,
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
		],
		hover: {
			snap: "x",
			columns: plan.table.series.map(({ key, label }) => ({ key, label })),
			stops: timeStops(plan.table, env, {
				plot,
				center: frame.time.center,
				titles: frame.titles,
				paints: plan.paints,
				...(painted.dotY === undefined ? {} : { y: painted.dotY }),
				...(painted.markAt === undefined ? {} : { markAt: painted.markAt }),
				...(painted.band === undefined ? {} : { band: painted.band }),
			}),
		},
	};
}
