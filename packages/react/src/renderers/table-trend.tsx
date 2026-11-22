import type { CSSProperties } from "react";
import type { Course } from "./table-over";

// A row's values over the answer's time buckets, drawn small before its number: how the row
// went, beside what it came to. Columns for a value that adds up (a count stands on zero), a
// line for one that does not (a rate is read by its shape, between its own least and most).
// Each row is drawn on its own scale: the chart says how the row moved, and the number beside
// it how large it is. It is for the eye; the buckets' own numbers are in the tile's rows.

type Vars = CSSProperties & Record<`--dd-${string}`, string>;

/** A column fills this much of its bucket's width. */
const FILL = 0.72;

/** The values of a course that are numbers. */
const numbersOf = (course: Course) => course.filter((value) => value !== null);

/** One column a bucket whose value is more than nothing, as tall as the value beside the row's largest. */
function Columns({ course }: { course: Course }) {
	const most = Math.max(0, ...numbersOf(course));
	return course.map((value, at) => {
		const tall = value === null || !(most > 0) ? 0 : Math.max(0, value) / most;
		if (!(tall > 0)) return null;
		const key = `c${String(at)}`;
		return <rect key={key} x={at + (1 - FILL) / 2} y={1 - tall} width={FILL} height={tall} />;
	});
}

/** The runs of buckets with a value, each as the points of a line: a bucket with none breaks it. */
export function runsOf(course: Course): string[] {
	const numbers = numbersOf(course);
	const least = Math.min(...numbers);
	const span = Math.max(...numbers) - least;
	const runs: string[][] = [[]];
	for (const [at, value] of course.entries()) {
		if (value === null) runs.push([]);
		// A course of one value is a level line, half way up.
		else
			runs
				.at(-1)
				?.push(`${String(at + 0.5)},${String(span > 0 ? 1 - (value - least) / span : 0.5)}`);
	}
	return runs.filter((run) => run.length > 0).map((run) => run.join(" "));
}

/** A line through the values, from the row's least to its most; a lone value between two gaps is a dot's worth of line. */
function Line({ course }: { course: Course }) {
	return runsOf(course).map((points) => {
		const [only, more] = points.split(" ");
		// One point draws nothing as a line: it is given a second, a hair along.
		const drawn = more === undefined && only !== undefined ? `${only} ${only}` : points;
		return <polyline key={points} points={drawn} />;
	});
}

/** The small chart of one row's buckets. Nothing for a row with no value in any bucket. */
export function Trend({ course, line }: { course: Course; line: boolean }) {
	if (numbersOf(course).length === 0) return null;
	const vars: Vars = { "--dd-buckets": String(course.length) };
	return (
		<svg
			className="dd-table-trend"
			data-form={line ? "line" : "columns"}
			viewBox={`0 0 ${String(course.length)} 1`}
			preserveAspectRatio="none"
			aria-hidden="true"
			focusable="false"
			style={vars}
		>
			{line ? <Line course={course} /> : <Columns course={course} />}
		</svg>
	);
}
