import type { Bucket, Series, Value } from "../data/types";
import { follows, running, starting } from "../scale/time";
import type { Paint, SceneNode } from "../scene/types";
import { SURFACE } from "../theme";
import { type At, alone, areaPath, broken, type Curve, lastOf, linePath } from "./lines";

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

type Parted = {
	/** The points whose values are whole, with a break wherever the data skips a bucket. */
	settled: At[];
	/** The first step out of a period the data covers only the end of, and the last step into one still running. */
	head: At[];
	tail: At[];
	open: boolean;
};

/** The line in its parts: what is final, and the dotted steps at an end that is not whole. */
function parted(points: readonly At[], buckets: readonly Bucket[]): Parted {
	const first = points.findIndex((p) => p !== undefined);
	const last = points.findLastIndex((p) => p !== undefined);
	const open = last !== -1 && running(buckets[last]);
	const late = first !== -1 && first !== last && starting(buckets[first]);
	const whole = points.map((p, i) =>
		(open && i === last) || (late && i === first) ? undefined : p,
	);
	return {
		settled: broken(whole, buckets),
		open,
		// A dotted step is drawn only to a neighbour: never across a bucket the data skips.
		head: late && follows(buckets, first + 1) ? [points[first], points[first + 1]] : [],
		tail: open && follows(buckets, last) ? [points[last - 1], points[last]] : [],
	};
}

/** The marks of one series' line. */
export function seriesLine(series: Series, at: LinePlace, look: LineLook): SceneNode[] {
	const points = pointsOf(series.values, at);
	const parts = parted(points, at.buckets);
	const quiet = look.quiet === true;
	const path = (d: string, dash?: string): SceneNode[] =>
		d === ""
			? []
			: [
					{
						kind: "path",
						part: "line",
						d,
						stroke: look.color,
						strokeWidth: quiet ? 1.5 : 2,
						...(dash === undefined ? {} : { dash }),
					},
				];
	return [
		...wash(broken(points, at.buckets), look),
		...ghost(series, at, look),
		...path(linePath(parts.settled, look.curve)),
		...path(linePath(parts.head, "straight"), DOTTED),
		...path(linePath(parts.tail, "straight"), DOTTED),
		...dots(quiet ? [] : alone(parts.settled), look.color),
		...endDot(quiet ? undefined : lastOf(points)?.at, { color: look.color, open: parts.open }),
	];
}

/** How a step into or out of a period that is not whole is drawn. */
const DOTTED = "1 5";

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
	const d = linePath(broken(pointsOf(series.previous, at), at.buckets), look.curve);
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
