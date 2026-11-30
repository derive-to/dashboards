import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type Env,
	fillPaint,
	type HoverStop,
	type LineOptions,
	lineChart,
	type Measure,
	type Points,
	type Scene,
	SURFACE,
	type TimeTable,
} from "../src/index";
import {
	names,
	numbers,
	pointsWriters,
	roomyEnvs,
	settled,
	settledTable,
	values,
} from "./arbitraries";
import { beforeAtStops, linesOffData, owed, reach, readsOf, withBefore, zeroOf } from "./drawn";
import { flat, of, pastWords, stopsOf } from "./scene";
import { offScale, PATH_SLACK, runsOf } from "./scene-data";
import { type Drawn, sceneLaws } from "./scene-laws";
import { owedPaints } from "./scene-paints";
import { across, paintFor, signIn, wayAsWritten, wayFromLevel } from "./scene-reads";
import { anyValue, charts } from "./time";
import { paintedSeries } from "./time-reads";

/**
 * A line chart with the space between two lines filled, or read around a level, keeps every law
 * of a chart; draws its lines straight through their values; fills from one line to the other at
 * each bucket, and to the level; cuts the fill, and a line read around a level, only where the
 * straight lines cross; colours each side by the difference as it is written; fills and counts
 * nothing where a value is missing or a period is not whole; and keeps the level on its axis.
 */

/** One line chart to judge: its table, where it is drawn, and how. */
type Case = { table: TimeTable; env: Env; options: LineOptions };

/** Every row a table's series may have, as long as the longest table. */
const ROW = { minLength: 40, maxLength: 40 };

/** A writer of points, about half the time: a share's gap is written only with one. */
const maybePoints = fc.option(pointsWriters, { nil: undefined });

const pointed = (points: Points | undefined) => (points === undefined ? {} : { points });

/** Any chart whose first series has a period before, the space between the two filled. */
const againstBefore: fc.Arbitrary<Case> = fc
	.record({ chart: charts, before: fc.array(values, ROW), points: maybePoints })
	.filter(({ chart, before }) =>
		before
			.slice(0, chart.table.x.buckets.length)
			.some((v) => typeof v === "number" && Number.isFinite(v)),
	)
	.map(({ chart: { table, env, header, look }, before, points }) => ({
		table: {
			...table,
			series: table.series.map((s, i) =>
				i === 0 ? { ...s, previous: before.slice(0, table.x.buckets.length) } : s,
			),
		},
		env,
		options: { ...header, ...look, between: ["s0"], ...pointed(points) },
	}));

/** Any chart of two series or more, the space between two of them filled. */
const againstOther: fc.Arbitrary<Case> = fc
	.record({ chart: charts, first: fc.nat(6), step: fc.nat(5), points: maybePoints })
	.filter(({ chart }) => chart.table.series.length > 1)
	.map(({ chart: { table, env, header, look }, first, step, points }) => {
		const count = table.series.length;
		const a = first % count;
		const b = (a + 1 + (step % (count - 1))) % count;
		const between = [`s${String(a)}`, `s${String(b)}`] as const;
		return { table, env, options: { ...header, ...look, between, ...pointed(points) } };
	});

/**
 * Any chart of one series read around a level: any number, or one of the series' own values, so
 * a value sits exactly on it.
 */
const aroundLevel: fc.Arbitrary<Case> = fc
	.record({
		chart: charts,
		level: numbers,
		own: fc.option(fc.nat(39), { nil: undefined }),
		label: names,
		points: maybePoints,
	})
	.map(({ chart: { table, env, header, look }, level, own, label, points }) => {
		const series = table.series.slice(0, 1);
		const picked = own === undefined ? null : settled(series[0]?.values[own] ?? null);
		const around = { value: picked ?? level, label };
		return {
			table: { ...table, series },
			env,
			options: { ...header, ...look, around, ...pointed(points) },
		};
	});

/**
 * A difference from a level of any size down to a millionth, either sign, or none: most are
 * smaller than the two values print apart ("12%" and "12%") and some are still written (0.6 pts).
 */
const nudges = fc.oneof(
	fc.constant(0),
	fc
		.tuple(fc.double({ min: -9, max: 9, noNaN: true }), fc.integer({ min: -6, max: 0 }))
		.map(([size, power]) => size * 10 ** power),
);

/** A line read around a level whose values lie near it: each its own nudge off the level. */
const nearLevel: fc.Arbitrary<Case> = fc
	.tuple(aroundLevel, fc.array(nudges, { minLength: 1, maxLength: 12 }))
	.map(([one, near]) => {
		const level = one.options.around?.value ?? 0;
		const nudged = (samples: readonly (number | null)[]) =>
			samples.map((value, i) => (value === null ? null : level + (near[i % near.length] ?? 0)));
		const series = one.table.series.map((s) => ({ ...s, values: nudged(s.values) }));
		return { ...one, table: { ...one.table, series } };
	});

/** Lines read around a level: any values, or values near the level. */
const levels = fc.oneof(aroundLevel, nearLevel);

/** The cases in a room with a plot for every bucket, read against no other level. */
const roomy = (cases: fc.Arbitrary<Case>): fc.Arbitrary<Case> =>
	fc
		.tuple(cases, roomyEnvs)
		.map(([one, env]) => ({ ...one, env, options: { ...one.options, references: [] } }));

const draw = ({ table, env, options }: Case) => lineChart(table, options, env);

const asDrawn = (cases: fc.Arbitrary<Case>): fc.Arbitrary<Drawn> =>
	cases.map((one) => ({
		env: one.env,
		draw: () => draw(one),
		settled: () => draw({ ...one, table: settledTable(one.table) }),
		some: anyValue(one.table),
	}));

describe.each([
	["with the space to its period before filled", againstBefore],
	["with the space between two series filled", againstOther],
	["read around a level", aroundLevel],
])("a line chart %s", (_name, cases) => {
	sceneLaws(asDrawn(cases));
});

/** A bucket's two values where both are there and its period is whole, and which way the first stands to the second as written. */
type Gap = { a: number; b: number; way: -1 | 0 | 1 } | undefined;

/** The two runs of values a case fills between, and the key of the series the first is. */
type Edges = { a: readonly (number | null)[]; b: readonly (number | null)[]; key: string };

/** The series of a table by its key. */
const seriesOf = (table: TimeTable, key: string | undefined) =>
	table.series.find((s) => s.key === key);

/** Each series' own colour, by the laws' palette rule. */
const ownPaints = (table: TimeTable) => owedPaints(paintedSeries(table));

/** A series' second edge: the level it is read around, else the other series, else its own period before. */
function secondOf(one: Case, first: readonly (number | null)[], other: readonly (number | null)[]) {
	const level = one.options.around?.value;
	return level === undefined ? other : first.map(() => level);
}

/** The keys of the series a case fills from, and to when that is another series. */
const keysOf = ({ table, options }: Case): readonly (string | undefined)[] =>
	options.between ?? [table.series[0]?.key];

/** What a case fills between: a series and its period before, two series, or a series and a level. */
function edgesOf(one: Case): Edges {
	const [first = "", second] = keysOf(one);
	const series = seriesOf(one.table, first);
	const other = seriesOf(one.table, second);
	const a = series?.values ?? [];
	return { a, b: secondOf(one, a, other?.values ?? series?.previous ?? []), key: first };
}

/**
 * The colour a case's fill owes by the way its first edge stands to its second: between two
 * series, the colour of the one on top; else good or bad by the measure's better way, and the
 * series' own colour where it has none.
 */
function owedPaint(one: Case): (way: number) => string {
	const [first, second] = keysOf(one);
	const paints = ownPaints(one.table);
	const paintOf = (key: string | undefined) =>
		paints[one.table.series.findIndex((s) => s.key === key)];
	const own = paintOf(first) ?? "";
	const other = paintOf(second);
	if (other !== undefined) return (way) => (way > 0 ? own : other);
	const better = seriesOf(one.table, first)?.measure.better;
	return (way) => paintFor(way, better, own);
}

/**
 * Each bucket's gap, from the data alone. Around a level the difference is what is written, so
 * its way is read from it; between two lines, from the two values as written.
 */
function gapsOf(one: Case, edges: Edges): Gap[] {
	const measure: Measure | undefined = one.table.series[0]?.measure;
	const wayOf = one.options.around === undefined ? wayAsWritten : wayFromLevel;
	return one.table.x.buckets.map((bucket, i): Gap => {
		const [a, b] = [settled(edges.a[i] ?? null), settled(edges.b[i] ?? null)];
		const whole = bucket.partial === undefined && measure !== undefined;
		return a === null || b === null || !whole
			? undefined
			: { a, b, way: wayOf(b, a, measure, one.options.points) };
	});
}

/**
 * Whether the stretch from a bucket to the next is owed a fill: both have a gap, no bucket is
 * skipped between them, and the gap reads as one at either end.
 */
function filledAfter(table: TimeTable, gaps: readonly Gap[], i: number): boolean {
	const [here, next] = [gaps[i], gaps[i + 1]];
	const [bucket, after] = [table.x.buckets[i], table.x.buckets[i + 1]];
	if (here === undefined || next === undefined || bucket === undefined || after === undefined)
		return false;
	return bucket.to >= after.from && (here.way !== 0 || next.way !== 0);
}

/** Whether a bucket is owed a fill's edge: the stretch before it or the one after it is filled. */
const owedAt = (table: TimeTable, gaps: readonly Gap[], i: number) =>
	filledAfter(table, gaps, i - 1) || filledAfter(table, gaps, i);

type At = { x: number; y: number };

/** One closed piece of a fill: its corners in order, and the colour it is filled in. */
type Piece = { points: At[]; color: string };

/** Every piece of every fill of a part. */
const piecesOf = (scene: Scene, part: "band" | "wash"): Piece[] =>
	of(scene, part, "path").flatMap((path) => {
		const { fill } = path;
		if (fill === undefined) return [];
		return runsOf(path.d).map((run) => ({ points: run.vertices, color: fillPaint(fill) }));
	});

/** Whether a point stands at a place across, to a path's rounding. */
const at = (x: number) => (point: { x: number }) => Math.abs(point.x - x) <= PATH_SLACK;

/** Whether two points are one, each to a path's rounding. */
const near = (a: At, b: At | undefined) =>
	b !== undefined && Math.hypot(a.x - b.x, a.y - b.y) <= 2 * PATH_SLACK;

/** The height of the level a scene is read around: its one reference line's. */
const levelOf = (scene: Scene) => of(scene, "reference", "line")[0]?.y1;

/**
 * Where a fill's second edge stands at each stop, read off the mark that draws it: the level's
 * line, the other series' value, or the dashed line of the period before.
 */
function secondAt(scene: Scene, one: Case): (stop: HoverStop) => number | undefined {
	const [first, second] = one.options.between ?? [];
	if (one.options.around !== undefined) return () => levelOf(scene);
	if (second !== undefined) return (stop) => stop.items.find((item) => item.key === second)?.y;
	const group = of(scene, "series", "group").find((g) => g.key === first);
	const before = group === undefined ? [] : beforeAtStops(group, stopsOf(scene));
	return (stop) => before.find((point) => point.stop === stop)?.y;
}

/** Where a fill's two edges stand at each stop, read off the lines it runs between; nothing where a line has no value. */
function linesAt(scene: Scene, one: Case): { a: At | undefined; b: At | undefined }[] {
	const { key } = edgesOf(one);
	const second = secondAt(scene, one);
	const point = (stop: HoverStop, y: number | undefined) =>
		y === undefined ? undefined : { x: stop.x, y };
	return stopsOf(scene).map((stop) => ({
		a: point(stop, stop.items.find((item) => item.key === key)?.y),
		b: point(stop, second(stop)),
	}));
}

/** How far a point is from the straight way between two others. */
function fromSegment(p: At, a: At, b: At): number {
	const along = { x: b.x - a.x, y: b.y - a.y };
	const length = along.x ** 2 + along.y ** 2;
	const t = length === 0 ? 0 : ((p.x - a.x) * along.x + (p.y - a.y) * along.y) / length;
	const share = Math.max(0, Math.min(1, t));
	return Math.hypot(p.x - (a.x + share * along.x), p.y - (a.y + share * along.y));
}

/** Whether a point is on the straight line an edge runs between two stops next to each other. */
const onWay = (p: At, from: At | undefined, to: At | undefined) =>
	from !== undefined && to !== undefined && fromSegment(p, from, to) <= 2 * PATH_SLACK;

/**
 * Whether a corner is where a fill may have one: at a line's own point at a stop, or where the
 * two straight lines cross between two stops, a point on both.
 */
const onLines = (corner: At, lines: readonly { a: At | undefined; b: At | undefined }[]) =>
	lines.some(
		(here, i) =>
			near(corner, here.a) ||
			near(corner, here.b) ||
			(onWay(corner, here.a, lines[i + 1]?.a) && onWay(corner, here.b, lines[i + 1]?.b)),
	);

/**
 * Every way a fill's edges miss the two values at a bucket: a bucket owed a fill with no corner
 * of it on one of its two lines there, a corner at a bucket owed none, and a corner anywhere
 * that is neither a line's own point at a bucket nor a crossing of the two straight lines. The
 * lines themselves are held to their values by the laws of lines.
 */
function edgesOff(scene: Scene, one: Case, part: "band" | "wash"): string[] {
	if (pastWords(scene).length === 0) return [];
	const gaps = gapsOf(one, edgesOf(one));
	const corners = piecesOf(scene, part).flatMap((piece) => piece.points);
	const lines = linesAt(scene, one);
	const missed = stopsOf(scene).flatMap((stop, i) => {
		if (gaps[i] === undefined || !owedAt(one.table, gaps, i))
			return corners.some(at(stop.x)) ? [`a fill at ${stop.key}, which is owed none`] : [];
		const met = [lines[i]?.a, lines[i]?.b].every((point) => corners.some((c) => near(c, point)));
		return met ? [] : [`no fill from line to line at ${stop.key}`];
	});
	const strays = corners
		.filter((corner) => !onLines(corner, lines))
		.map((corner) => `a fill's corner off its lines at ${String(corner.x)}, ${String(corner.y)}`);
	return [...missed, ...strays];
}

/** The x of each stop either side of every place where the data skips a bucket. */
const skipsOf = (table: TimeTable, scene: Scene) =>
	table.x.buckets.flatMap((bucket, i) => {
		const next = table.x.buckets[i + 1];
		const [from, to] = [stopsOf(scene)[i], stopsOf(scene)[i + 1]];
		if (next === undefined || from === undefined || to === undefined) return [];
		return bucket.to < next.from ? [{ from: from.x, to: to.x }] : [];
	});

/** Every run of a fill that reaches across a bucket with no gap, or across buckets the data skips. */
function acrossNothing(scene: Scene, one: Case, part: "band" | "wash") {
	const gaps = gapsOf(one, edgesOf(one));
	const holes = stopsOf(scene).flatMap((stop, i) =>
		gaps[i] === undefined ? [{ from: stop.x, to: stop.x }] : [],
	);
	const fills = of(scene, part, "path").flatMap((path) =>
		path.fill === undefined ? [] : [path.d],
	);
	return across(fills, [...holes, ...skipsOf(one.table, scene)]);
}

/** Whether a case's gap is written beside its value: always, but for a share with no writer of points. */
const written = ({ table, options }: Case) =>
	table.series[0]?.measure.share !== true || options.points !== undefined;

/** How far apart two lines must stand at a bucket for a fill between them to show its colour there. */
const APART = 4 * PATH_SLACK;

/**
 * Every bucket where the fill's colour or the sign written beside the value is not the one the
 * gap owes, by the way the first value stands to the second as written: the sign the tooltip
 * writes the gap with, and the colour of each piece of the fill that stands between the two
 * lines there, where they are far enough apart to show one.
 */
function sidesOff(scene: Scene, one: Case, part: "band" | "wash"): string[] {
	if (pastWords(scene).length === 0) return [];
	const edges = edgesOf(one);
	const gaps = gapsOf(one, edges);
	const pieces = piecesOf(scene, part);
	const lines = linesAt(scene, one);
	const paint = owedPaint(one);
	return stopsOf(scene).flatMap((stop, i) => {
		const gap = gaps[i];
		if (gap === undefined) return [];
		const aside = stop.items.find((item) => item.key === edges.key)?.aside ?? "";
		const signed = written(one) && signIn(aside) !== gap.way;
		const worn = gap.way === 0 ? [] : standingAt(pieces, lines[i]).map((piece) => piece.color);
		return [
			...(signed ? [`${stop.key} is written "${aside}", owed ${String(gap.way)}`] : []),
			...worn
				.filter((color) => color !== paint(gap.way))
				.map((color) => `${stop.key} is filled ${color}, owed ${paint(gap.way)}`),
		];
	});
}

/**
 * The pieces of a fill that stand between its two lines at a bucket, a corner on each, where
 * the lines are far enough apart there for a fill to show its colour. A piece that only ends
 * at the bucket, where the lines cross beside it, has no corner on both.
 */
function standingAt(
	pieces: readonly Piece[],
	lines: { a: At | undefined; b: At | undefined } | undefined,
): Piece[] {
	const [a, b] = [lines?.a, lines?.b];
	if (a === undefined || b === undefined || Math.abs(a.y - b.y) <= APART) return [];
	return pieces.filter(
		(piece) => piece.points.some((p) => near(p, a)) && piece.points.some((p) => near(p, b)),
	);
}

const GRAINS = "(?:hour|day|week|month|quarter|year)s?";

/** How many periods a summary says the first stood above the second in, and of how many; none when it does not say. */
function countsSaid(summary: string): { above: number; of: number } | undefined {
	const said = new RegExp(` in (?<above>[\\d,]+) of (?<of>[\\d,]+) ${GRAINS}[,.]`, "u").exec(
		summary,
	);
	const read = (text: string | undefined) => Number((text ?? "").replaceAll(",", ""));
	return said === null ? undefined : { above: read(said.groups?.above), of: read(said.groups?.of) };
}

/** How many whole periods the data has both values in, and in how many the first reads above. */
function countsOwed(one: Case): { above: number; of: number } | undefined {
	const gaps = gapsOf(one, edgesOf(one)).filter((gap) => gap !== undefined);
	return gaps.length === 0
		? undefined
		: { above: gaps.filter((gap) => gap.way > 0).length, of: gaps.length };
}

describe.each([
	["a series and its period before", againstBefore],
	["two series", againstOther],
])("the fill between %s", (_name, cases) => {
	it("draws every line straight through its values, on one scale, whatever curve is asked for", () => {
		fc.assert(
			fc.property(cases, (one) => {
				expect(linesOffData(draw(one), one.table, "straight")).toEqual([]);
			}),
		);
	});

	it("has its edges on the two lines at each bucket, place for place, and its only other corners where the straight lines cross", () => {
		fc.assert(
			fc.property(roomy(cases), (one) => {
				expect(edgesOff(draw(one), one, "band")).toEqual([]);
			}),
		);
	});

	it("wears at each bucket the colour the difference as written owes, and writes the gap with that sign", () => {
		fc.assert(
			fc.property(roomy(cases), (one) => {
				expect(sidesOff(draw(one), one, "band")).toEqual([]);
			}),
		);
	});

	it("is not drawn where either value is missing, where the period is not whole, or across a bucket the data skips", () => {
		fc.assert(
			fc.property(roomy(cases), (one) => {
				expect(acrossNothing(draw(one), one, "band")).toEqual([]);
			}),
		);
	});

	it("counts in its summary the whole periods with both values, and those the first reads above in", () => {
		fc.assert(
			fc.property(cases, (one) => {
				expect(countsSaid(draw(one).summary)).toEqual(countsOwed(one));
			}),
		);
	});
});

/** The dash of a step into or out of a period that is not whole: the house's, stated here apart from `src`. */
const STEP = "1 5";

/** The solid runs of a scene's lines, each with the colour it is drawn in. */
const lineRuns = (scene: Scene): Piece[] =>
	of(scene, "line", "path")
		.filter((line) => line.dash !== STEP)
		.flatMap((line) =>
			runsOf(line.d).map((run) => ({ points: run.vertices, color: line.stroke ?? "" })),
		);

/**
 * Every corner of a line read around a level that is neither a value's own point nor where the
 * straight line between two values meets the level: a line is cut nowhere else.
 */
function cutsOff(scene: Scene, one: Case): string[] {
	const lines = linesAt(scene, one);
	return lineRuns(scene)
		.flatMap((run) => run.points)
		.filter((corner) => !onLines(corner, lines))
		.map((corner) => `a cut at ${String(corner.x)}, ${String(corner.y)}`);
}

/** The colour of each dot a scene draws on its lines, where it stands: its fill, or its ring's when it is hollow. */
const dotsOf = (scene: Scene) =>
	flat(scene.nodes).flatMap((n) =>
		n.kind === "circle" && (n.part === "dot" || n.part === "end")
			? [{ x: n.cx, y: n.cy, color: (n.stroke === SURFACE ? n.fill : n.stroke) ?? "" }]
			: [],
	);

/**
 * Every bucket not drawn on the side its value is written on. A whole bucket that reads above
 * or below the level is shown to a pointer in its side's colour, as are the dot it stands alone
 * as and, where it stands clear of the level, each run of the line through its point. A value
 * in a period that is not whole is shown in the chart's own colour: it is not judged.
 */
function sidesDrawnOff(scene: Scene, one: Case): string[] {
	const level = levelOf(scene);
	if (level === undefined) return [];
	const gaps = gapsOf(one, edgesOf(one));
	const paint = owedPaint(one);
	const own = ownPaints(one.table)[0] ?? "";
	const runs = lineRuns(scene);
	const dots = dotsOf(scene);
	return stopsOf(scene).flatMap((stop, i) => {
		const item = stop.items[0];
		const gap = gaps[i];
		if (item === undefined || gap?.way === 0) return [];
		const owes = gap === undefined ? own : paint(gap.way);
		const clear = gap !== undefined && Math.abs(item.y - level) > APART;
		const worn = [
			item.color,
			...dots.filter((dot) => near(dot, item)).map((dot) => dot.color),
			...runs
				.filter((run) => clear && run.points.some((p) => near(p, item)))
				.map((run) => run.color),
		];
		return worn
			.filter((color) => color !== owes)
			.map((color) => `${stop.key} is drawn ${color}, owed ${owes}`);
	});
}

/** Every fill of a line read around a level that does not lie on one side of it, fading to nothing at it. */
function washesOff(scene: Scene): string[] {
	const level = levelOf(scene);
	if (level === undefined) return [];
	return of(scene, "wash", "path").flatMap((wash) => {
		const { fill } = wash;
		if (fill === undefined || typeof fill === "string" || !("fade" in fill)) return [];
		const ys = runsOf(wash.d).flatMap((run) => run.vertices.map((v) => v.y));
		const above = ys.every((y) => y <= level + PATH_SLACK) && fill.from > 0 && fill.to === 0;
		const below = ys.every((y) => y >= level - PATH_SLACK) && fill.from === 0 && fill.to > 0;
		return above || below ? [] : [`a wash in ${fill.fade} on both sides of the level`];
	});
}

/** Every way a scene's one level is off the scale its values are drawn on, or outside its plot. */
function levelOff(scene: Scene, one: Case): string[] {
	const lines = of(scene, "reference", "line");
	const base = zeroOf(scene) ?? scene.plot.y;
	const level = { key: "level", value: one.options.around?.value ?? 0 };
	const marks = stopsOf(scene).flatMap((stop) =>
		stop.items.map((item) => ({ key: `${item.key} ${stop.key}`, at: base - item.y })),
	);
	const data = one.table.series.flatMap((series) =>
		one.table.x.buckets.flatMap((bucket, i) => {
			const value = settled(series.values[i] ?? null);
			return value === null ? [] : [{ key: `${series.key} ${bucket.label}`, value }];
		}),
	);
	const outside = lines.filter(
		(line) => line.y1 < scene.plot.y - 1e-6 || line.y1 > scene.plot.y + scene.plot.height + 1e-6,
	);
	return [
		...(lines.length === (pastWords(scene).length === 0 ? 0 : 1) ? [] : ["not one level"]),
		...outside.map((line) => `the level at ${String(line.y1)}, outside the plot`),
		...offScale(
			[...marks, ...lines.map((line) => ({ key: "level", at: base - line.y1 }))],
			owed(scene, [...data, level]),
			{
				span: reach([...withBefore(one.table.series), level.value], {
					reads: readsOf(one.table),
				}),
				...(zeroOf(scene) === undefined ? {} : { zero: 0 }),
			},
		),
	];
}

describe("a line read around a level", () => {
	it("keeps the level inside its axis for any data, at its height on the values' own scale", () => {
		fc.assert(
			fc.property(roomy(aroundLevel), (one) => {
				expect(levelOff(draw(one), one)).toEqual([]);
			}),
		);
	});

	it("draws its line straight through its values, on one scale, and cuts it only where it meets the level", () => {
		fc.assert(
			fc.property(roomy(aroundLevel), (one) => {
				const scene = draw(one);
				expect(cutsOff(scene, one)).toEqual([]);
				expect(valuesOffLine(scene, one)).toEqual([]);
			}),
		);
	});

	it("draws each bucket's side as its value is written: its line, its dot and its swatch in the side's colour, a period not whole in the chart's own", () => {
		fc.assert(
			fc.property(roomy(levels), (one) => {
				expect(sidesDrawnOff(draw(one), one)).toEqual([]);
			}),
		);
	});

	it("fills from the line to the level at each whole bucket, each fill on one side and nothing at the level", () => {
		fc.assert(
			fc.property(roomy(aroundLevel), (one) => {
				const scene = draw(one);
				expect(edgesOff(scene, one, "wash")).toEqual([]);
				expect(washesOff(scene)).toEqual([]);
			}),
		);
	});

	it("fills each bucket in its side's colour, and writes its difference from the level with that sign", () => {
		fc.assert(
			fc.property(roomy(levels), (one) => {
				expect(sidesOff(draw(one), one, "wash")).toEqual([]);
			}),
		);
	});

	it("fills nothing where the value is missing, where the period is not whole, or across a bucket the data skips", () => {
		fc.assert(
			fc.property(roomy(aroundLevel), (one) => {
				expect(acrossNothing(draw(one), one, "wash")).toEqual([]);
			}),
		);
	});

	it("counts in its summary the whole periods with a value, and those that read above the level", () => {
		fc.assert(
			fc.property(levels, (one) => {
				expect(countsSaid(draw(one).summary)).toEqual(countsOwed(one));
			}),
		);
	});
});

/**
 * Every value of a line read around a level that no run of its line passes through and no dot
 * stands at: cut into its sides, the line still goes through each of its values.
 */
function valuesOffLine(scene: Scene, one: Case): string[] {
	const points = [...lineRuns(scene).flatMap((run) => run.points), ...dotsOf(scene)];
	const dotted = of(scene, "line", "path")
		.filter((line) => line.dash === STEP)
		.flatMap((line) => runsOf(line.d).flatMap((run) => run.vertices));
	const { key } = edgesOf(one);
	return stopsOf(scene).flatMap((stop) => {
		const item = stop.items.find((found) => found.key === key);
		if (item === undefined) return [];
		return [...points, ...dotted].some((p) => near(p, item)) ? [] : [`no line through ${stop.key}`];
	});
}
