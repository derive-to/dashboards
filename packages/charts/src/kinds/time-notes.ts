import type { Env } from "../data/types";
import { alongLine, eventNotes, levelNotes, marked } from "../marks/notes";
import type { Painted, TimePlan } from "./time-plan";
import type { TimePlot } from "./time-plot";

// What a chart over time is read against, laid over its marks: the levels (a goal, an
// average) and the moments (a launch), each named clear of the lines where it can be.

/**
 * The places along the lines painted: what a level's name keeps clear of where it can. A kind
 * that paints no lines (columns) gives none.
 */
const traced = (plan: TimePlan, frame: TimePlot, painted: Painted) =>
	plan.table.series.flatMap((series) =>
		alongLine(
			frame.buckets.map((_bucket, i) => {
				const y = painted.dotY?.(series, i);
				return y === undefined ? undefined : { x: frame.time.center(i), y };
			}),
		),
	);

/** What the chart is read against, drawn: moments under the marks, level lines and names over. */
export function notesOf(plan: TimePlan, frame: TimePlot, at: { env: Env; painted: Painted }) {
	const { plot, place } = frame;
	const [first] = plan.table.series;
	// The lines are traced only for a name to keep clear of: most charts have none, and the
	// trace walks every point of every line.
	const noted = (plan.notes.references ?? []).length + (plan.notes.events ?? []).length > 0;
	const room = {
		plot,
		measure: at.env.measure,
		lines: noted ? traced(plan, frame, at.painted) : [],
	};
	const levels = marked(
		levelNotes(
			plan.notes.references ?? [],
			{ place, text: first === undefined ? String : first.measure.text },
			room,
		),
		room,
	);
	const moments = marked(eventNotes(plan.notes.events ?? [], { x: frame.time.at }, room), {
		...room,
		taken: levels.taken,
	});
	return { levels, moments };
}
