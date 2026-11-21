import type { Env, Series } from "../data/types";
import { thinningStep } from "../marks/budget";
import { linePoints, pointsOf, seriesLine } from "../marks/series-line";
import { LINE_KEPT } from "../marks/thin";
import type { Paint, SceneNode } from "../scene/types";
import { ownPaint } from "../theme";
import { columnAt, groupedBars, mergedTargets } from "./columns-marks";
import type { CourseLayout } from "./course-layout";
import type { Painted } from "./time-chart";

// A course's marks, and nothing else: the columns a column chart draws (the bucket still running
// lighter, a value below zero hanging from it) or the line a line chart draws (broken where a
// value is missing, its step into the bucket still running dotted, a dot at its end). Every mark
// is the time kinds' own, so the course reads as their small sibling. All of it is one group,
// the series', as a line chart's series is.

/** What a course's marks are drawn with: where they go, the chart's own colour, and the room. */
export type CourseAt = { layout: CourseLayout; series: Series; own: Paint; env: Env };

/** The course's colour: the series' own when it brings one (Other's grey when it is that), else the chart's. A series' slot is not read. */
export const colorOf = (series: Series, at: Pick<CourseAt, "own">): Paint =>
	ownPaint(series) ?? at.own;

/** Columns from zero, one a bucket, or one for several where a bucket's own would be under a pixel. */
function columnsOf(at: CourseAt): Painted {
	const { frame, merge, drawn } = at.layout;
	const columns = columnAt(frame, [colorOf(at.series, at)], { given: [at.series], merge });
	return mergedTargets(groupedBars(drawn.series, columns), merge);
}

/** The line, thinned to what its pixels show, and where each of its values sits. */
function lineOf(at: CourseAt): Painted {
	const { frame } = at.layout;
	const { buckets, plot, time, place } = frame;
	const step = thinningStep(
		linePoints(at.series, false),
		LINE_KEPT,
		buckets.length / Math.max(1, plot.width),
	);
	const where = { buckets, center: time.center, place, step };
	const points = pointsOf(at.series.values, where);
	return {
		nodes: seriesLine(at.series, where, { color: colorOf(at.series, at), curve: "straight" }),
		labelY: () => void 0,
		dotY: (_series, i) => points[i]?.y,
	};
}

/** The course drawn, as one group keyed by its series. */
export function courseNodes(at: CourseAt): Painted {
	const painted = at.layout.shape === "columns" ? columnsOf(at) : lineOf(at);
	const group: SceneNode = {
		kind: "group",
		part: "series",
		key: at.series.key,
		children: [...painted.nodes],
	};
	return { ...painted, nodes: [group] };
}
