import { least, most } from "../data/range";
import type { Env } from "../data/types";
import { roomy } from "../layout/frame";
import { columnWidth } from "../marks/budget";
import { timeScale } from "../scale/time";
import { type Place, placeable, placeOn, type ValueAxis } from "../scale/value";
import type { Box } from "../scene/types";
import {
	type DrawnColumns,
	drawnIn,
	FILL,
	heightsOf,
	type Merge,
	mergeOf,
	sizeFor,
} from "./columns-data";
import type { Course, Shape } from "./course-data";
import { END_ROOM, type TimePlot } from "./time-chart";

// Where a course goes: all of its box is its plot, with no room kept for a header, an axis or
// a name. Columns take the box edge to edge and stand on zero, which is always on their scale
// (a course of counts with its base cut would read as a collapse). A line is scaled to its own
// least and most, as a stat's course is (it shows shape, not size), and keeps the room the dot
// at its end needs on every side. More buckets than a column's pixel share a column, as a column
// chart's do (`columns-data.ts`).

export type CourseLayout = {
	shape: Shape;
	plot: Box;
	/** The plot as the marks of a chart over time read it: its time, its scale and where a value sits. */
	frame: TimePlot;
	/** How the buckets are drawn in columns, and the columns' values: a bucket a column for a line. */
	merge: Merge;
	drawn: DrawnColumns;
};

/**
 * The least and the most of some values, zero among them when `zero`. Columns of nothing but
 * zero stand on a scale from zero to one, at its foot; a line of one value is level.
 */
function axisOf(values: readonly number[], zero: boolean): ValueAxis {
	const kept = [...values.map((v) => placeable(v)), ...(zero ? [0] : [])];
	const [min, max] = kept.length === 0 ? [0, 0] : [least(kept), most(kept)];
	return { min, max: zero && min === max ? 1 : max, ticks: [] };
}

/** Where a value sits between two heights: a level course, every value one, runs through the middle. */
function placeIn(axis: ValueAxis, bottom: number, top: number): Place {
	if (axis.min === axis.max) return () => (bottom + top) / 2;
	const scale = placeOn(axis, bottom, top);
	return (value) => scale(placeable(value));
}

/** The plot a shape is drawn in: the whole box for columns, the box less the end dot's room for a line. */
function plotOf(shape: Shape, env: Env): Box {
	const inset = shape === "line" ? END_ROOM : 0;
	return {
		x: inset,
		y: inset,
		width: env.width - 2 * inset,
		height: env.height - 2 * inset,
	};
}

/**
 * Where a course's marks go; nothing when it has no value to draw, or a box under the least a
 * plot may be, where it draws nothing and keeps its summary.
 */
export function layoutOf(course: Course, shape: Shape, env: Env): CourseLayout | undefined {
	const box = { x: 0, y: 0, width: env.width, height: env.height };
	if (!roomy(box)) return undefined;
	const plot = plotOf(shape, env);
	const { x } = course.table;
	const bands = shape === "columns";
	const time = timeScale(x, { from: plot.x, to: plot.x + plot.width }, bands);
	// A line runs through every bucket's point; columns too narrow for a pixel share one.
	const size = bands ? sizeFor(time.band, columnWidth(1, FILL)) : 1;
	const merge = mergeOf(x, size);
	const drawn = drawnIn([course.series], merge, false);
	const axis = axisOf(heightsOf(drawn), bands);
	const place = placeIn(axis, plot.y + plot.height, plot.y);
	const frame: TimePlot = { buckets: x.buckets, plot, axis, place, time, base: [] };
	return { shape, plot, frame, merge, drawn };
}
