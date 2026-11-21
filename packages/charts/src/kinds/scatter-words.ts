import type { Measure } from "../data/types";
import { counted, noValue, summary } from "../describe";
import { lazyStop } from "../scene/lazy";
import type { HoverStop } from "../scene/types";
import type { Placed } from "./scatter-data";
import type { ScatterDot } from "./scatter-layout";
import { colorOf, type ScatterAt } from "./scatter-marks";

// A scatter in words: which two measures, how many points it was given and how many had no value
// (no place, or in a sized chart no size), and how the measures move together, said only when the
// data says it plainly. The correlation coefficient is computed from the points; a strength under
// a half, or too few points to judge, says nothing about a direction. And what a pointer finds at
// a dot.

/** Fewer points than this say nothing about how two measures move together. */
const FEWEST = 5;
const STRONG = 0.5;

/** The correlation coefficient of the points' x and y; nothing when either does not vary. */
function correlation(points: readonly Placed[]): number | undefined {
	const n = points.length;
	if (n < 2) return undefined;
	const mx = points.reduce((sum, p) => sum + p.x, 0) / n;
	const my = points.reduce((sum, p) => sum + p.y, 0) / n;
	let sxy = 0;
	let sxx = 0;
	let syy = 0;
	for (const p of points) {
		sxy += (p.x - mx) * (p.y - my);
		sxx += (p.x - mx) ** 2;
		syy += (p.y - my) ** 2;
	}
	const r = sxy / Math.sqrt(sxx * syy);
	return Number.isFinite(r) ? r : undefined;
}

/** "Revenue tends to rise with Seats", when the correlation is strong enough to say. */
function direction(points: readonly Placed[], at: { x: Measure; y: Measure }): string | undefined {
	const r = points.length < FEWEST ? undefined : correlation(points);
	if (r === undefined || Math.abs(r) <= STRONG) return undefined;
	return r > 0
		? `${at.y.label} tends to rise with ${at.x.label}`
		: `${at.y.label} tends to fall as ${at.x.label} rises`;
}

/**
 * What a scatter's words are written with: its two measures, and the measure its dots' sizes
 * show, when they show one.
 */
export type Wording = { x: Measure; y: Measure; size?: Measure | undefined };

/**
 * What a scatter's summary speaks of: the points the chart cleaned (not the points given
 * again), how many it was given, and how many groups its colours tell apart.
 */
export type Plotted = { points: readonly Placed[]; given: number; groups: number };

/**
 * What a scatter shows: how many points it was given; when dots are drawn (`shown` of them),
 * how many groups their colours tell apart (said of two or more, as a legend names them) and
 * the measure their sizes show; how the measures move together, the points that had no place
 * because a value was missing, and in a sized chart the points drawn with no size.
 */
export function describeScatter(data: Plotted, at: Wording & { shown: number }): string {
	const { points, given, groups } = data;
	const drawn = at.shown > 0;
	const sized = drawn ? at.size : undefined;
	const sizeless = sized === undefined ? 0 : points.filter((p) => p.size === undefined).length;
	return summary(
		[
			`Scatter of ${at.y.label} against ${at.x.label}`,
			counted(given, "point"),
			drawn && groups > 1 ? counted(groups, "group") : undefined,
			sized === undefined ? undefined : `sized by ${sized.label}`,
		],
		[
			direction(points, at),
			noValue(given - points.length, "point"),
			noValue(sizeless, "point with no size", "points with no size"),
		],
	);
}

/**
 * What a pointer finds at a dot: its name, its two values, and its size when it has one. Each
 * item carries the dot's radius, so the lit ring goes round the whole of a large dot.
 */
export function stopOf(
	dot: ScatterDot,
	at: ScatterAt & { x: Measure; y: Measure; size?: Measure | undefined },
): HoverStop {
	const color = colorOf(dot.point, at);
	const item = (key: string, measure: Measure, value: number) => ({
		key,
		label: measure.label,
		value: measure.text(value),
		color,
		x: dot.x,
		y: dot.y,
		r: dot.r,
	});
	const { size } = dot.point;
	// A dot's values are written when its stop is first read: piling 20,000 dots writes none.
	return lazyStop({ key: dot.key, x: dot.x, y: dot.y, title: dot.point.label }, () => [
		item("x", at.x, dot.point.x),
		item("y", at.y, dot.point.y),
		...(at.size === undefined || size === undefined ? [] : [item("size", at.size, size)]),
	]);
}
