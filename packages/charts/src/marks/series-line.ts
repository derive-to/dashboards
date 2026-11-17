import type { Bucket, Series, Value } from "../data/types";
import { follows, running } from "../scale/time";
import type { Paint, SceneNode } from "../scene/types";
import { SURFACE } from "../theme";
import { type At, alone, areaPath, type Curve, lastOf, linePath } from "./lines";

// One series as a line: its path, broken where a value or a bucket is missing; its last
// segment dashed and its end dot hollow when the last period is still running, so an
// unfinished value reads as unfinished and not as a fall; and the comparison period behind it,
// thinner and dotted, in the same colour.

export type LineLook = {
	color: Paint;
	curve: Curve;
	/** A wash under the line, down to this level. */
	washTo?: number;
	/** Grey context: thinner, and with no dots. */
	quiet?: boolean;
};

export type LinePlace = {
	buckets: readonly Bucket[];
	center: (index: number) => number;
	place: (value: number) => number;
};

/** Each value's point, by its bucket's place; nothing where there is no value. */
export function pointsOf(values: readonly Value[], at: LinePlace): At[] {
	return at.buckets.map((_bucket, i) => {
		const value = values[i] ?? null;
		return value === null ? undefined : { x: at.center(i), y: at.place(value) };
	});
}

/** The points with a break put in wherever the data skips a bucket, so the path stops there. */
function broken(points: readonly At[], buckets: readonly Bucket[]): At[] {
	return points.flatMap((point, i) =>
		i > 0 && !follows(buckets, i) ? [undefined, point] : [point],
	);
}

/** The marks of one series' line. */
export function seriesLine(series: Series, at: LinePlace, look: LineLook): SceneNode[] {
	const points = pointsOf(series.values, at);
	const last = lastOf(points);
	const open = last !== undefined && running(at.buckets[last.index]);
	// The part that is final, and the last step into a period still running.
	const settled = open ? points.map((p, i) => (i === last.index ? undefined : p)) : points;
	const tail = open ? [points[last.index - 1], points[last.index]] : [];
	const width = look.quiet === true ? 1.5 : 2;
	const path = (d: string, dash?: string): SceneNode[] =>
		d === ""
			? []
			: [
					{
						kind: "path",
						part: "line",
						d,
						stroke: look.color,
						strokeWidth: width,
						...(dash === undefined ? {} : { dash }),
					},
				];
	return [
		...wash(points, look),
		...ghost(series, at, look),
		...path(linePath(broken(settled, at.buckets), look.curve)),
		...path(linePath(tail, "straight"), "1 5"),
		...dots(look.quiet === true ? [] : alone(broken(settled, at.buckets)), look.color),
		...endDot(look.quiet === true ? undefined : last?.at, { color: look.color, open }),
	];
}

function wash(points: readonly At[], look: LineLook): SceneNode[] {
	if (look.washTo === undefined) return [];
	const d = areaPath(points, look.washTo, look.curve);
	return d === ""
		? []
		: [{ kind: "path", part: "wash", d, fill: { fade: look.color, from: 0.2, to: 0 } }];
}

/** The comparison period, place for place, behind the line. */
function ghost(series: Series, at: LinePlace, look: LineLook): SceneNode[] {
	if (series.previous === undefined) return [];
	const d = linePath(pointsOf(series.previous, at), look.curve);
	return d === ""
		? []
		: [
				{
					kind: "path",
					part: "before",
					d,
					stroke: look.color,
					strokeWidth: 1.5,
					dash: "2 4",
					opacity: 0.55,
				},
			];
}

const dots = (points: readonly { x: number; y: number }[], color: Paint): SceneNode[] =>
	points.map((p) => ({ kind: "circle", part: "dot", cx: p.x, cy: p.y, r: 2, fill: color }));

/** The dot at the line's end: filled when its value is final, hollow while its period runs. */
function endDot(
	at: { x: number; y: number } | undefined,
	look: { color: Paint; open: boolean },
): SceneNode[] {
	if (at === undefined) return [];
	return [
		{
			kind: "circle",
			part: "end",
			cx: at.x,
			cy: at.y,
			r: 3.5,
			fill: look.open ? SURFACE : look.color,
			stroke: look.open ? look.color : SURFACE,
			strokeWidth: look.open ? 2 : 1.5,
		},
	];
}
