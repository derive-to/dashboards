import { checkInput, keysOf } from "../data/clean";
import type { Env, TimeTable } from "../data/types";
import { bare } from "../layout/frame";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { mergedWords } from "./columns-words";
import { anyValue, courseOf, shapeOf } from "./course-data";
import { layoutOf } from "./course-layout";
import { type CourseAt, courseNodes } from "./course-marks";
import { describeCourse, stopsOf } from "./course-words";

// A course: the small trend beside a headline number. One series over time, drawn alone in
// whatever box it is given (typically 96 to 180 pixels wide and 36 to 56 tall), with no header,
// no axis, no numbers and no legend: the number beside it, and its tooltip, say what it reads.
// A measure that adds up (a count, a sum) is drawn as columns standing on zero; one that does not
// (a rate, an average) as a line scaled to its own least and most, ending in a dot. Its marks are
// the column and line kinds' own, the bucket still running drawn lighter or dotted as there, and
// a pointer finds each bucket as on any chart over time. In a box under the least a plot may be,
// it draws nothing and keeps its summary.

export type CourseOptions = {
	/** Columns or a line; by the measure when left out: columns for one that adds up, a line for the rest. */
	shape?: "columns" | "line";
	/** The palette place of the course's colour. A series that brings its own colour keeps it. */
	slot?: number;
};

/** The keys courseChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<CourseOptions>({ shape: true, slot: true });

/** A course of the table's first series over time, alone in its box. */
export function courseChart(given: TimeTable | undefined, options: CourseOptions, env: Env): Scene {
	checkInput({ what: "course", data: given }, options, env, { known: KEYS, needs: [] });
	const drawn = courseOf(given);
	const shape = shapeOf(drawn?.series, options.shape);
	const layout = drawn === undefined || !anyValue(drawn) ? undefined : layoutOf(drawn, shape, env);
	if (drawn === undefined || layout === undefined)
		return bare(env, {}, describeCourse(drawn, { env, merged: {} }));
	// Columns that hold several buckets say so: in the summary, and beside each bucket a pointer finds.
	const wording = { env, merged: mergedWords(layout.merge, drawn.table.x, env) };
	const said = describeCourse(drawn, wording);
	const at: CourseAt = { layout, series: drawn.series, own: seriesPaint(options.slot ?? 0), env };
	const painted = courseNodes(at);
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		summary: said,
		nodes: painted.nodes,
		hover: { snap: "x", stops: stopsOf(drawn, at, painted, wording) },
	};
}
