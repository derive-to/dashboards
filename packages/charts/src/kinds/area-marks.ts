import { isRunning, isStarting } from "@derive-to/dashboards-core";
import { follows } from "../data/buckets";
import type { Series } from "../data/types";
import { type Stack, stackedAt } from "../layout/stack";
import { thinningStep } from "../marks/budget";
import { bandPath, linePath, type Point } from "../marks/lines";
import { BAND_KEPT, thin } from "../marks/thin";
import type { Paint, SceneNode } from "../scene/types";
import { MARK, MUTED, paintAt, repeatsOf } from "../theme";
import type { Curve, Painted, TimePlot } from "./time-chart";

// A stacked area chart's marks: one band a series, a tint under an edge in the series' own
// colour. The edge at full strength is what tells one band from the next; the tint says where
// it reaches, and lets the grid show through. What is not whole (a late start, a period still
// running) is drawn faint. A band is thinned before any point of it is made: its places are
// read straight from the stack, and only those a pixel column can show become points.

/** A band's two edges, place for place, as drawn. */
type Edges = { top: Point[]; bottom: Point[] };

/**
 * A series' places along its band, a break (nothing) wherever it has no value or the data skips
 * a bucket, so a band stops there as a line does.
 */
function placesOf(stack: Stack, s: number, buckets: TimePlot["buckets"]): (number | undefined)[] {
	const places: (number | undefined)[] = [];
	for (let i = 0; i < stack.places; i++) {
		if (i > 0 && !follows(buckets, i)) places.push(undefined);
		places.push(stackedAt(stack, s, i) ? i : undefined);
	}
	return places;
}

/**
 * A series' band thinned as a line is (`marks/thin.ts`): its two edges together, so a long
 * series draws a few places to a thinning column; then each kept place made into its two points.
 */
function edgesOf(stack: Stack, s: number, at: { frame: TimePlot; step: number }): Edges {
	const { frame, step } = at;
	const [from, to] = [stack.from[s], stack.to[s]];
	if (from === undefined || to === undefined) return { top: [], bottom: [] };
	const top = (i: number) => frame.place(to[i] ?? 0);
	const bottom = (i: number) => frame.place(from[i] ?? 0);
	const kept = thin(placesOf(stack, s, frame.buckets), {
		x: (i) => frame.time.center(i),
		ys: [top, bottom],
		step,
	});
	const point = (i: number | undefined, y: (i: number) => number): Point =>
		i === undefined ? undefined : { x: frame.time.center(i), y: y(i) };
	return { top: kept.map((i) => point(i, top)), bottom: kept.map((i) => point(i, bottom)) };
}

/**
 * The bands, each a tint, then their upper edges over all of them, each in its band's own
 * colour: drawn last, no edge lies under the tint of the band above it.
 */
function bandNodes(drawn: readonly Edges[], look: AreaAt): SceneNode[] {
	const repeats = repeatsOf(drawn.map((_edges, s) => paintAt(look.paints, s)));
	return [
		...drawn.map(
			(edges, s): SceneNode => ({
				kind: "path",
				part: "band",
				...(look.keys[s] === undefined ? {} : { key: look.keys[s] }),
				d: bandPath(edges.top, edges.bottom, look.curve),
				fill: paintAt(look.paints, s),
				opacity: MARK.areaFill,
			}),
		),
		...drawn.map(
			(edges, s): SceneNode => ({
				kind: "path",
				part: "edge",
				...(look.keys[s] === undefined ? {} : { key: look.keys[s] }),
				d: linePath(edges.top, look.curve),
				...(repeats[s] === true ? { dash: MARK.repeat } : {}),
				stroke: paintAt(look.paints, s),
				strokeWidth: look.dense ? MARK.hair : MARK.context,
			}),
		),
	];
}

/** What the bands are drawn with: each one's colour and series, how they bend, and the buckets they run over. */
type AreaAt = {
	dense: boolean;
	paints: readonly Paint[];
	/** Each band's series, as the data names it. */
	keys: readonly string[];
	curve: Curve;
};

/**
 * How far past the plot a clip of the bands reaches, across (twice that up and down): past the
 * edge of a band's stroke and its names' halo, so a clip cuts the bands in time and nothing else.
 */
const CLIP_PAD = 2;

/** A boundary between settled and partial data can belong to both ends of a short series. */
const partialEdges = (late: boolean, from: number, open: boolean, to: number) => [
	...new Set([...(late ? [from] : []), ...(open ? [to] : [])]),
];

/**
 * The bands with what is not whole drawn faint: the first step, when the data starts part of
 * the way into its first period, and the last, when its period is still running. So neither
 * reads as a rise or a fall, as a line's dotted step and a column's faint bar do not.
 */
function settledAndOpen(nodes: SceneNode[], frame: TimePlot): SceneNode[] {
	const last = frame.buckets.length - 1;
	const late = last >= 1 && isStarting(frame.buckets[0]);
	const open = last >= 1 && isRunning(frame.buckets[last]);
	if (!late && !open) return nodes;
	const { plot } = frame;
	const from = late ? frame.time.center(1) : plot.x - CLIP_PAD;
	const to = open ? frame.time.center(last - 1) : plot.x + plot.width + CLIP_PAD;
	const tall = { y: plot.y - 2 * CLIP_PAD, height: plot.height + 4 * CLIP_PAD };
	const faint = (x: number, width: number): SceneNode => ({
		kind: "group",
		part: "open",
		clip: { x, width, ...tall },
		opacity: MARK.partialFill,
		children: nodes,
	});
	const boundary = (x: number): SceneNode => ({
		kind: "line",
		part: "open",
		x1: x,
		x2: x,
		y1: plot.y,
		y2: plot.y + plot.height,
		stroke: MUTED,
		strokeWidth: MARK.hair,
		dash: MARK.moment,
	});
	return [
		...(late ? [faint(plot.x - CLIP_PAD, from - plot.x + CLIP_PAD)] : []),
		{
			kind: "group",
			part: "settled",
			clip: { x: from, width: to - from, ...tall },
			children: nodes,
		},
		...(open ? [faint(to, plot.x + plot.width + CLIP_PAD - to)] : []),
		...partialEdges(late, from, open, to).map((x) => boundary(x)),
	];
}

/** The stacked bands, each named at the middle of its right end. */
export function bandsIn(
	frame: TimePlot,
	stacked: { series: readonly Series[]; stack: Stack },
	look: { paints: readonly Paint[]; curve: Curve },
): Painted {
	const { series, stack } = stacked;
	// A band goes through three points a place: its two edges, and the line along its top.
	const step = thinningStep(
		3 * series.length,
		BAND_KEPT,
		stack.places / Math.max(1, frame.plot.width),
	);
	const drawn = series.map((_one, s) => edgesOf(stack, s, { frame, step }));
	const at = (s: number, i: number) => {
		const [from, to] = [stack.from[s]?.[i], stack.to[s]?.[i]];
		return from === undefined || to === undefined || !stackedAt(stack, s, i)
			? undefined
			: { top: frame.place(to), bottom: frame.place(from) };
	};
	return {
		nodes: settledAndOpen(
			bandNodes(drawn, {
				...look,
				dense: frame.time.band < 1,
				keys: series.map((s) => s.key),
			}),
			frame,
		),
		labelY: (s) => {
			const end = at(s, stack.places - 1);
			return end === undefined ? undefined : (end.top + end.bottom) / 2;
		},
		dotY: (one, i) => at(series.indexOf(one), i)?.top,
	};
}
