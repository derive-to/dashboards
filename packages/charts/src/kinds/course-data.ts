import { isRunning, isStarting } from "@derive-to/dashboards-core";
import { type Checked, cleanTable, isGiven } from "../data/clean";
import { ChartInputError } from "../data/input-error";
import type { Series, TimeTable } from "../data/types";

// A course's data before any of it is drawn: the one series it draws, over the buckets it
// draws, and whether it is drawn as columns or as a line.

/** Columns for a measure that adds up (a count, a sum), a line for one that does not (a rate, an average). */
export type Shape = "columns" | "line";

/** The course as it is drawn: its table of one series, and that series. */
export type Course = { table: TimeTable; series: Series };

/**
 * The course: the table's first series, cleaned, over its buckets. A first bucket the data
 * starts part of the way into is left out, as a stat's course leaves it out: a part of a week
 * reads as a fall, and a course has no room to say it is a part. A bucket still running is
 * kept, and drawn as running. A series' comparison period is not drawn: a course is one line.
 */
export function courseOf(given: Checked<TimeTable | undefined>): Course | undefined {
	if (!isGiven(given)) return undefined;
	const table = cleanTable(given);
	const [first] = table.series;
	if (first === undefined) return undefined;
	const { buckets, titles } = table.x;
	const from = isStarting(buckets[0]) && !isRunning(buckets[0]) ? 1 : 0;
	const { previous: _previous, texts, ...rest } = first;
	const series: Series = {
		...rest,
		values: rest.values.slice(from),
		...(texts === undefined ? {} : { texts: texts.slice(from) }),
	};
	const x = {
		...table.x,
		buckets: buckets.slice(from),
		...(titles === undefined ? {} : { titles: titles.slice(from) }),
	};
	return { table: { x, series: [series] }, series };
}

/** The shape asked for, else columns for values that add up and a line for the rest; a shape that is neither is refused. */
export function shapeOf(series: Series | undefined, asked: unknown): Shape {
	if (asked === "columns" || asked === "line") return asked;
	if (asked !== undefined) throw new ChartInputError("shape", "Expected columns, line.");
	return series?.measure.additive === false ? "line" : "columns";
}

/** Whether a course has any value to draw. */
export const anyValue = (course: Course | undefined) =>
	course?.series.values.some((v) => v !== null) === true;
