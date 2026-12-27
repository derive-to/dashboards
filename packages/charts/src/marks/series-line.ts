import { isRunning, isStarting } from "@derive-to/dashboards-core";
import { follows } from "../data/buckets";
import type { Bucket, Series, Value } from "../data/types";
import type { Paint, SceneNode } from "../scene/types";
import { MARK } from "../theme";
import { dot, widestReach } from "./dot";
import { alone, areaPath, broken, type Curve, lastOf, linePath, type Point } from "./lines";
import { thinned } from "./thin";

// One series as a line: its path, broken where a value or a bucket is missing; its last
// segment dashed and its end dot hollow when the last period is still running, so an
// unfinished value reads as unfinished and not as a fall; and the comparison period behind it,
// thinner and dotted, in the same colour. Every path is thinned to what its pixels can show
// (`thinned`): a series of ten thousand points draws a few to a pixel column, not all of them.

export type LineLook = {
	color: Paint;
	curve: Curve;
	/** A wash under the line, down to this level. */
	washTo?: number;
	/** Grey context: thinner, and with no dots. */
	quiet?: boolean;
	/** A second cue for a colour an earlier series wears (`repeatsOf`). */
	dash?: string;
};

export type LinePlace = {
	buckets: readonly Bucket[];
	center: (index: number) => number;
	place: (value: number) => number;
	/** How many pixels wide a thinning column is: one, unless the mark budget asks for wider (`marks/budget.ts`). */
	step?: number;
	/** Draw straight on over places with no value, in place of a break. */
	join?: boolean;
};

/** How many points a series' line goes through at each place: its line, its wash's two edges, and its comparison period's line. */
export const linePoints = (series: Series, washed: boolean): number =>
	1 + (washed ? 2 : 0) + (series.previous === undefined ? 0 : 1);

/** The radius of the dot at a line's end. */
const END = 3.5;
/** How far the dot at a line's end reaches past the line's last point, filled or hollow. */
export const END_REACH = widestReach(END);
/** The radius of a point that stands alone between two gaps: a little less than a line's end, which it is not. */
const LONE = 3;

/** Each value's point, by its bucket's place; nothing where there is no value. */
export function pointsOf(values: readonly Value[], at: LinePlace): Point[] {
	return at.buckets.map((_bucket, i) => {
		const value = values[i] ?? null;
		return value === null ? undefined : { x: at.center(i), y: at.place(value) };
	});
}

/** The points a path runs through: broken wherever the data skips a bucket or a value, or joined over it when asked. */
const pathOf = (points: readonly Point[], at: LinePlace): Point[] =>
	thinned(
		at.join === true ? points.filter((p) => p !== undefined) : broken(points, at.buckets),
		at.step,
	);

type Parted = {
	/** The points whose values are whole, with a break wherever the data skips a bucket, thinned to what the pixels show. */
	settled: Point[];
	/** The first step out of a period the data covers only the end of, and the last step into one still running. */
	head: Point[];
	tail: Point[];
	open: boolean;
};

/**
 * The point a dotted step runs to or from, beside the end at `from`: its neighbour, when it has a
 * value and the data skips no bucket between them; for a joined line, the nearest with a value.
 */
function beside(points: readonly Point[], at: LinePlace, from: { end: number; way: 1 | -1 }) {
	const { end, way } = from;
	if (at.join === true)
		return way === 1
			? points.slice(end + 1).find((p) => p !== undefined)
			: points.slice(0, end).findLast((p) => p !== undefined);
	return follows(at.buckets, way === 1 ? end + 1 : end) ? points[end + way] : undefined;
}

/** The line in its parts: what is final, and the dotted steps at an end that is not whole. */
export function parted(points: readonly Point[], at: LinePlace): Parted {
	const { buckets } = at;
	const first = points.findIndex((p) => p !== undefined);
	const last = points.findLastIndex((p) => p !== undefined);
	const open = last !== -1 && isRunning(buckets[last]);
	const late = first !== -1 && first !== last && isStarting(buckets[first]);
	// A late first value with nothing to step to stays in the line, where it shows as a point of
	// its own: no value is ever left undrawn.
	const next = late ? beside(points, at, { end: first, way: 1 }) : undefined;
	const back = open ? beside(points, at, { end: last, way: -1 }) : undefined;
	// Two values, both of periods that are not whole, are one step: it is drawn once.
	const before = next !== undefined && next === points[last] ? undefined : back;
	const whole = points.map((p, i) =>
		(open && i === last) || (next !== undefined && i === first) ? undefined : p,
	);
	return {
		settled: pathOf(whole, at),
		open,
		head: next === undefined ? [] : [points[first], next],
		tail: before === undefined ? [] : [before, points[last]],
	};
}

/** The marks of one series' line. */
export function seriesLine(series: Series, at: LinePlace, look: LineLook): SceneNode[] {
	const points = pointsOf(series.values, at);
	const parts = parted(points, at);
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
						strokeWidth: quiet ? MARK.context : MARK.line,
						...(dash === undefined ? {} : { dash }),
					},
				];
	return [
		...wash(pathOf(points, at), look),
		...ghost(series, at, look),
		...path(linePath(parts.settled, look.curve), look.dash),
		...path(linePath(parts.head, "straight"), MARK.step),
		...path(linePath(parts.tail, "straight"), MARK.step),
		...dots(quiet ? [] : alone(parts.settled), look.color),
		...endDot(quiet ? undefined : lastOf(points)?.at, { color: look.color, open: parts.open }),
	];
}

function wash(points: readonly Point[], look: LineLook): SceneNode[] {
	if (look.washTo === undefined) return [];
	const d = areaPath(points, look.washTo, look.curve);
	return d === ""
		? []
		: [{ kind: "path", part: "wash", d, fill: { fade: look.color, from: MARK.wash, to: 0 } }];
}

/** The comparison period, place for place, behind the line. */
export function ghost(series: Series, at: LinePlace, look: LineLook): SceneNode[] {
	if (series.previous === undefined) return [];
	const before = pathOf(pointsOf(series.previous, at), at);
	const d = linePath(before, look.curve);
	return d === ""
		? []
		: [
				{
					kind: "path",
					part: "before",
					d,
					stroke: look.color,
					strokeWidth: MARK.context,
					dash: MARK.before,
					opacity: MARK.faint,
				},
			];
}

/** A point with no neighbour to join to: a small dot, so one value between two gaps still shows. */
export const dots = (points: readonly { x: number; y: number }[], color: Paint): SceneNode[] =>
	points.map((p) => dot({ ...p, r: LONE, color, part: "dot" }));

/** The dot at the line's end: filled when its value is final, hollow while its period runs. */
export function endDot(
	at: { x: number; y: number } | undefined,
	look: { color: Paint; open: boolean },
): SceneNode[] {
	if (at === undefined) return [];
	return [dot({ ...at, r: END, color: look.color, hollow: look.open, part: "end" })];
}
