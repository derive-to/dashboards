import { running, starting } from "../data/buckets";
import type { Series } from "../data/types";
import { type Span, stacked } from "../layout/stack";
import { bandPath, broken, linePath, type Point } from "../marks/lines";
import { thinnedBand } from "../marks/thin";
import type { Paint, SceneNode } from "../scene/types";
import { MARK, MUTED, paintAt } from "../theme";
import type { Curve, Painted, TimePlot } from "./time-chart";

// A stacked area chart's marks: one band a series, a tint under an edge in the series' own
// colour. The edge at full strength is what tells one band from the next; the tint says where
// it reaches, and lets the grid show through. What is not whole (a late start, a period still
// running) is drawn faint.

type Bands = { tops: Point[][]; bottoms: Point[][] };

/** Each series' upper and lower edge, place for place. */
function bandsOf(spans: readonly (readonly (Span | undefined)[])[], frame: TimePlot): Bands {
	const edge = (pick: (span: Span) => number) =>
		spans.map((row) =>
			row.map(
				(span, i): Point =>
					span === undefined ? undefined : { x: frame.time.center(i), y: frame.place(pick(span)) },
			),
		);
	return { tops: edge((span) => span.to), bottoms: edge((span) => span.from) };
}

/**
 * The bands, each a tint, then their upper edges over all of them, each in its band's own
 * colour: drawn last, no edge lies under the tint of the band above it.
 */
function bandNodes(bands: Bands, look: AreaAt): SceneNode[] {
	// A band stops where the data skips a bucket, as a line does, and is thinned as a line is:
	// its two edges together, so a long series draws a few places to a pixel column.
	const gapped = (points: readonly Point[]) => broken(points, look.buckets);
	const drawn = bands.tops.map((top, s) =>
		thinnedBand(gapped(top), gapped(bands.bottoms[s] ?? [])),
	);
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
				d: linePath(edges.top, look.curve),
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
	buckets: TimePlot["buckets"];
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
	const late = last >= 1 && starting(frame.buckets[0]);
	const open = last >= 1 && running(frame.buckets[last]);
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
	series: readonly Series[],
	look: { paints: readonly Paint[]; curve: Curve },
): Painted {
	const spans = stacked(
		series.map((s) => s.values),
		frame.buckets.length,
	);
	const bands = bandsOf(spans, frame);
	return {
		nodes: settledAndOpen(
			bandNodes(bands, {
				...look,
				dense: frame.time.band < 1,
				keys: series.map((s) => s.key),
				buckets: frame.buckets,
			}),
			frame,
		),
		labelY: (s) => {
			const top = bands.tops[s]?.at(-1);
			const bottom = bands.bottoms[s]?.at(-1);
			return top === undefined || bottom === undefined ? undefined : (top.y + bottom.y) / 2;
		},
		dotY: (one, i) => bands.tops[series.indexOf(one)]?.[i]?.y,
	};
}
