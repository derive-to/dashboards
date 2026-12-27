import type { Series } from "../data/types";
import { zeroOn } from "../marks/axes";
import { thinningStep } from "../marks/budget";
import { alone, lastOf, linePath, type Point } from "../marks/lines";
import {
	dots,
	endDot,
	ghost,
	type LinePlace,
	linePoints,
	parted,
	pointsOf,
	seriesLine,
} from "../marks/series-line";
import { LINE_KEPT, thin } from "../marks/thin";
import type { Paint, SceneNode } from "../scene/types";
import { MARK, OTHER, repeatsOf, SURFACE, signPaint } from "../theme";
import {
	type LineFill,
	placesOf,
	type Station,
	type Stretch,
	sideAt,
	stretchesOf,
} from "./line-fill";
import type { Curve, Painted, TimePlot } from "./time-chart";

// A line chart's marks: one line per series, the grey context under the series in colour, and
// a wash under a line that stands alone. Asked to fill (`line-fill.ts`), it draws the space
// between two lines as a band under both, or reads one line around a level: a fill from the
// line to the level that fades to nothing there, and, where the measure says which way is
// better, the line itself in each side's colour, cut where it crosses the level.

/** A series as its line is drawn: in its colour, or quiet (grey context) when others have the focus. */
export type LineSeries = { series: Series; color: Paint; quiet: boolean };

/** What the lines are drawn with: where they go, how they bend, whether they are washed, and what is filled. */
export type LineAt = {
	frame: TimePlot;
	curve?: Curve | undefined;
	wash?: boolean | undefined;
	join?: boolean | undefined;
	fill?: LineFill | undefined;
};

/** Where the marks stand, and how wide a thinning column is. */
type Where = LinePlace & { step: number };

/** How many points a fill goes through at each place, past its lines': its two edges. */
const FILL_POINTS = 2;

/** The colour of a series as its line is drawn. */
const paintOf = (drawn: readonly LineSeries[], series: Series): Paint =>
	drawn.find((d) => d.series === series)?.color ?? OTHER;

/**
 * The colour each side of a fill wears (`colorOf`), by the way its first edge stands to its
 * second. Between two series, the colour of whichever line is on top, never good or bad: two
 * peers have no better one. Against a series' own period before, or a level, good on the
 * better side and bad on the other where the measure says which way is better, else the
 * series' own colour on both (`signPaint`).
 */
function colorOf(fill: LineFill, drawn: readonly LineSeries[]): (sign: number) => Paint {
	const own = paintOf(drawn, fill.series);
	const { against } = fill;
	if (against.kind !== "series") return (sign) => signPaint(sign, fill.series.measure, own);
	const other = paintOf(drawn, against.series);
	return (sign) => (sign > 0 ? own : other);
}

/** The fill's stretches, each on one side, through the buckets the pixels can show. */
function fillStretches(fill: LineFill, where: Where): Stretch[] {
	const { gaps } = fill;
	const y = (edge: "a" | "b") => (i: number) => where.place(gaps[i]?.[edge] ?? 0);
	const kept = thin(placesOf(gaps, where.buckets), {
		x: where.center,
		ys: [y("a"), y("b")],
		step: where.step,
	});
	return stretchesOf(
		kept.map((i): Station | undefined => {
			const gap = i === undefined ? undefined : gaps[i];
			return i === undefined || gap === undefined ? undefined : { x: where.center(i), ...gap };
		}),
	);
}

/** Points in order with none twice in a row, nor the last on the first: two edges meet in one point where they cross. */
function distinct(points: readonly { x: number; y: number }[]) {
	const same = (a: { x: number; y: number } | undefined, b: { x: number; y: number }) =>
		a !== undefined && a.x === b.x && a.y === b.y;
	const kept = points.filter((point, i) => !same(points[i - 1], point));
	const last = kept.at(-1);
	return last !== undefined && kept.length > 1 && same(kept[0], last) ? kept.slice(0, -1) : kept;
}

/** A stretch's outline: along its first edge, back along its second, and closed. */
function outline(stretch: Stretch, place: Where["place"]): string {
	const top = stretch.stations.map((s) => ({ x: s.x, y: place(s.a) }));
	const foot = stretch.stations.toReversed().map((s) => ({ x: s.x, y: place(s.b) }));
	const d = linePath(distinct([...top, ...foot]), "straight");
	return d === "" ? "" : `${d}Z`;
}

/**
 * The fill's two sides, each as one path of all its stretches: the first edge above the second,
 * then below it. A stretch whose gap reads as none at both its ends is on neither side, and is
 * not filled: nothing is claimed of a gap that reads as none.
 */
function sidesOf(fill: LineFill, where: Where): { sign: 1 | -1; d: string }[] {
	const stretches = fillStretches(fill, where);
	return ([1, -1] as const).flatMap((sign) => {
		const d = stretches
			.filter((stretch) => stretch.sign === sign)
			.map((stretch) => outline(stretch, where.place))
			.join("");
		return d === "" ? [] : [{ sign, d }];
	});
}

/**
 * The space between two lines, filled at the strength an area's band has, under both lines:
 * between a series and its own period before it carries the series' key, since it is that
 * series' gap; between two series it is neither one's.
 */
function bandNodes(fill: LineFill, where: Where, paint: (sign: number) => Paint): SceneNode[] {
	const key = fill.against.kind === "before" ? { key: fill.series.key } : {};
	return sidesOf(fill, where).map(
		({ sign, d }): SceneNode => ({
			kind: "path",
			part: "band",
			...key,
			d,
			fill: paint(sign),
			opacity: MARK.areaFill,
		}),
	);
}

/**
 * The fill between a line and the level it is read around: strongest at the line's furthest
 * reach and fading to nothing at the level, on either side of it.
 */
function washNodes(fill: LineFill, where: Where, paint: (sign: number) => Paint): SceneNode[] {
	return sidesOf(fill, where).map(({ sign, d }): SceneNode => {
		const [from, to] = sign > 0 ? [MARK.areaFill, 0] : [0, MARK.areaFill];
		return { kind: "path", part: "wash", d, fill: { fade: paint(sign), from, to } };
	});
}

/** How a line read around a level is drawn: in the chart's own colour where it is not judged, and thinner as grey context. */
type AroundLook = { own: Paint; quiet: boolean; paint: (sign: number) => Paint };

/** A path of a line's width in a colour; nothing for no path. */
function stroked(d: string, look: { color: Paint; width: number; dash?: string }): SceneNode[] {
	if (d === "") return [];
	const dash = look.dash === undefined ? {} : { dash: look.dash };
	return [{ kind: "path", part: "line", d, stroke: look.color, strokeWidth: look.width, ...dash }];
}

/**
 * The settled line in pieces, each in its side's colour, cut where it crosses the level: one
 * path a colour, a break between two pieces of it.
 */
function sidedLine(
	stretches: readonly Stretch[],
	at: { place: Where["place"]; width: number; paint: (sign: number | undefined) => Paint },
): SceneNode[] {
	const runs = new Map<Paint, Point[]>();
	for (const stretch of stretches) {
		const color = at.paint(stretch.sign);
		const run = stretch.stations.map((s) => ({ x: s.x, y: at.place(s.a) }));
		runs.set(color, [...(runs.get(color) ?? []), undefined, ...run]);
	}
	return [...runs].flatMap(([color, points]) =>
		stroked(linePath(points, "straight"), { color, width: at.width }),
	);
}

/**
 * A stroke of the surface along a line, a dot's ring wider than the line on each side: drawn
 * under the line and over its fill, it keeps the line clear of its own fill, as a ring keeps a
 * dot clear of a line. It is part of the wash, so a host that hides one hides the other.
 */
function clearOf(d: string, width: number): SceneNode[] {
	if (d === "") return [];
	return [{ kind: "path", part: "wash", d, stroke: SURFACE, strokeWidth: width + 2 * MARK.ring }];
}

/**
 * One series read around a level. Under its line, the fill to the level and a wider stroke of
 * the surface, which keeps the line clear of its own fill. Where the measure says which way is
 * better the line, its dots and its end wear their side's colour; a step into or out of a
 * period that is not whole, and that period's dot, stay in the chart's own: they are not judged.
 */
function aroundNodes(fill: LineFill, where: Where, look: AroundLook): SceneNode[] {
	const { series } = fill;
	const level = fill.against.kind === "level" ? fill.against.level.value : 0;
	const points = pointsOf(series.values, where);
	const parts = parted(points, where);
	const bucketAt = new Map(where.buckets.map((_bucket, i) => [where.center(i), i]));
	const paint = (sign: number | undefined) => (sign === undefined ? look.own : look.paint(sign));
	const sideOf = (point: { x: number } | undefined) => {
		const i = point === undefined ? undefined : bucketAt.get(point.x);
		return i === undefined ? undefined : sideAt(fill, where.buckets, i);
	};
	const stations = parts.settled.map((point): Station | undefined => {
		const i = point === undefined ? undefined : bucketAt.get(point.x);
		const value = i === undefined ? null : (series.values[i] ?? null);
		if (point === undefined || i === undefined || value === null) return undefined;
		return { x: point.x, a: value, b: level, sign: fill.gaps[i]?.sign };
	});
	const width = look.quiet ? MARK.context : MARK.line;
	const settled = linePath(parts.settled, "straight");
	const last = lastOf(points)?.at;
	return [
		...washNodes(fill, where, look.paint),
		...clearOf(settled, width),
		...ghost(series, where, { color: look.own, curve: "straight" }),
		...(series.measure.better === undefined
			? stroked(settled, { color: look.own, width })
			: sidedLine(stretchesOf(stations), { place: where.place, width, paint })),
		...stroked(linePath(parts.head, "straight"), { color: look.own, width, dash: MARK.step }),
		...stroked(linePath(parts.tail, "straight"), { color: look.own, width, dash: MARK.step }),
		...(look.quiet ? [] : alone(parts.settled).flatMap((p) => dots([p], paint(sideOf(p))))),
		...endDot(look.quiet ? undefined : last, { color: paint(sideOf(last)), open: parts.open }),
	];
}

/**
 * What a fill draws: a band under every line, or, for the one series read around a level, that
 * series' own marks in place of a plain line's.
 */
type FillMarks = {
	bands: SceneNode[];
	around?: { series: Series; nodes: (d: LineSeries) => SceneNode[] };
};

/** A fill's marks; none for a chart that fills nothing. */
function fillMarks(
	fill: LineFill | undefined,
	drawn: readonly LineSeries[],
	where: Where,
): FillMarks {
	if (fill === undefined) return { bands: [] };
	const paint = colorOf(fill, drawn);
	if (fill.against.kind !== "level") return { bands: bandNodes(fill, where, paint) };
	const nodes = (d: LineSeries) =>
		aroundNodes(fill, where, { own: d.color, quiet: d.quiet, paint });
	return { bands: [], around: { series: fill.series, nodes } };
}

/** The lines: grey context first, then the series in reverse, so the first is drawn on top; a fill between two lines under them all. */
export function lineNodes(drawn: readonly LineSeries[], at: LineAt): Painted {
	const { frame, fill } = at;
	const { plot, place, time } = frame;
	// A line that fills to another line or to a level has no wash to zero as well.
	const washed = fill === undefined && (at.wash ?? drawn.length === 1);
	const step = thinningStep(
		drawn.reduce((sum, d) => sum + linePoints(d.series, washed && !d.quiet), 0) +
			(fill === undefined ? 0 : FILL_POINTS),
		LINE_KEPT,
		frame.buckets.length / Math.max(1, plot.width),
	);
	const where = {
		buckets: frame.buckets,
		center: time.center,
		place,
		step,
		join: at.join === true,
	};
	// A wash fills down to zero, or is not drawn: filled to a floor above zero, it would say that floor is nothing.
	const base = zeroOn(frame.axis, place);
	// A fill's edge is straight from value to value: a smoothed line would not meet it.
	const curve = fill === undefined ? (at.curve ?? "straight") : "straight";
	const order = [...drawn.filter((d) => d.quiet), ...drawn.filter((d) => !d.quiet).toReversed()];
	const repeats = repeatsOf(drawn.map((d) => (d.quiet ? OTHER : d.color)));
	const filled = fillMarks(fill, drawn, where);
	const plain = (d: LineSeries) =>
		seriesLine(d.series, where, {
			color: d.color,
			curve,
			...(d.quiet ? { quiet: true } : {}),
			...(repeats[drawn.indexOf(d)] === true ? { dash: MARK.repeat } : {}),
			...(washed && !d.quiet && base !== undefined ? { washTo: base } : {}),
		});
	const nodes = order.map(
		(d): SceneNode => ({
			kind: "group",
			part: "series",
			key: d.series.key,
			children: filled.around?.series === d.series ? filled.around.nodes(d) : plain(d),
		}),
	);
	// Each series' points, worked out once: a pointer and the notes ask for them bucket by bucket.
	const points = new Map(drawn.map(({ series }) => [series, pointsOf(series.values, where)]));
	return {
		nodes: [...filled.bands, ...nodes],
		labelY: (i) => {
			const value = drawn[i]?.series.values.findLast((v) => v !== null) ?? null;
			return value === null ? undefined : place(value);
		},
		dotY: (series, i) => points.get(series)?.[i]?.y,
	};
}
