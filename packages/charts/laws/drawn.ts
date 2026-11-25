import {
	type Curve,
	type HoverStop,
	pairKey,
	type Scene,
	type SceneNode,
	type Series,
	type TimeTable,
	type Value,
} from "../src/index";
import { settled } from "./arbitraries";
import { flat, of, pastWords, stopsOf } from "./scene";
import {
	type Datum,
	offPaths,
	offScale,
	PATH_SLACK,
	type Placed,
	runsOf,
	strays,
	verticesAt,
} from "./scene-data";
import { axisUp } from "./scene-ticks";

// Each mark of the kinds over time read off its scene and paired with the datum it stands for,
// for `offScale`: a line's dot, a band's thickness (a column's height is in `drawn-columns.ts`,
// a stat's course in `drawn-course.ts`, a bar's and a cell's in `drawn-rows.ts`), each held to
// the numbers on its value axis too. The data is read as it was given, never as the chart
// cleaned or placed it.

/** Every value of a table that has one, keyed by its series and its bucket. */
export function valuesOf(table: TimeTable, read = (value: number) => value): Datum[] {
	return table.series.flatMap((series) =>
		table.x.buckets.flatMap((bucket, i) => {
			const value = settled(series.values[i] ?? null);
			return value === null ? [] : [{ key: pairKey(series.key, bucket.label), value: read(value) }];
		}),
	);
}

/** How a scale steps: by one, for a measure that counts in whole numbers. */
type Steps = { whole?: boolean } | undefined;

/**
 * How far apart some values reach, zero among them when `zero`: what a scale made for them
 * spans. A scale read in whole numbers (`reads`) steps by one, and so spans one at least.
 */
export function reach(values: readonly Value[], how: { zero?: boolean; reads?: Steps } = {}) {
	const kept = [...values.map((v) => settled(v)), ...(how.zero === false ? [] : [0])].filter(
		(v) => v !== null,
	);
	const apart = kept.length === 0 ? 0 : Math.max(...kept) - Math.min(...kept);
	return Math.max(apart, how.reads?.whole === true ? 1 : 0);
}

/** What reads a table's scale: its first series' measure. */
export const readsOf = (table: TimeTable) => table.series[0]?.measure;

/**
 * How far a table's stacks reach, at most: every value's size, bucket by bucket, added up; one
 * at least, on a scale read in whole numbers.
 */
export const stacksOf = (table: TimeTable) =>
	Math.max(
		readsOf(table)?.whole === true ? 1 : 0,
		...table.x.buckets.map((_b, i) =>
			table.series.reduce((sum, s) => sum + Math.abs(settled(s.values[i] ?? null) ?? 0), 0),
		),
	);

/** Every value of a table, as given. */
export const allOf = (table: TimeTable) => table.series.flatMap((s) => s.values);

/** Every value a chart of lines makes its scale for: each series' values and its comparison period's. */
export const withBefore = (series: readonly Series[]) =>
	series.flatMap((s) => [...s.values, ...(s.previous ?? [])]);

/** The height of value zero on a plot over time: its zero line. */
export const zeroOf = (scene: Scene) => of(scene, "zero", "line")[0]?.y1;

/**
 * The data a scene must draw: all of it, read from the data given, unless the scene is its
 * header and its words (a chart with no room, which may say so in one muted line). The base law
 * holds a chart with room to drawing something, so this never lets a chart that should draw
 * off with drawing nothing.
 */
export const owed = <T>(scene: Scene, data: readonly T[]): readonly T[] =>
	pastWords(scene).length === 0 ? [] : data;

/** Marks that must stand on a zero line a scene does not have. */
export const noZero = (marks: readonly unknown[]) => (marks.length === 0 ? [] : ["no zero line"]);

/**
 * What is wrong between a series' values and the line its group draws: a value no line passes
 * through and no dot stands at, and a point of the line its values do not owe (`strays`: a line
 * is held between its values, by the way it is drawn when `curve` says it).
 */
export function offItsLine(
	group: SceneNode,
	points: readonly { x: number; y: number }[],
	curve?: Curve,
) {
	const marksIn = flat([group]);
	const ds = marksIn.flatMap((n) => (n.kind === "path" && n.part === "line" ? [n.d] : []));
	const dots = marksIn.flatMap((n) => (n.kind === "circle" ? [{ x: n.cx, y: n.cy }] : []));
	return [
		...offPaths(points, { ds, dots }).map(
			(p) => `no line of ${String(group.key)} through ${String(p.y)}`,
		),
		...strays(ds, points, curve).map(
			(p) => `the line of ${String(group.key)} strays to ${String(p.x)}, ${String(p.y)}`,
		),
	];
}

/** The key of a value of a comparison period: its own value's key (its series and bucket), and "before". */
export const beforeKey = (key: string) => pairKey(key, "before");

/** Every value of each series' comparison period, keyed by its series and bucket as the period before. */
function beforeOf(table: TimeTable): Datum[] {
	return table.series.flatMap((series) =>
		table.x.buckets.flatMap((bucket, i) => {
			const value = settled(series.previous?.[i] ?? null);
			return value === null ? [] : [{ key: beforeKey(pairKey(series.key, bucket.label)), value }];
		}),
	);
}

/** Whether two points of a path stand at one place across, a thousandth apart at most. */
const atOneX = (a: { x: number }, b: { x: number } | undefined) =>
	b !== undefined && Math.abs(a.x - b.x) <= PATH_SLACK;

/**
 * The points of a series group's comparison period, read off the dashed `before` path in it:
 * each point the path passes through at a stop, paired with that stop, at its height as drawn.
 * A step's corners, between stops, stand for no value. `stops` are the stops of the group's
 * plot: a scene's, or one panel's of small multiples.
 */
export function beforeAtStops(group: SceneNode, stops: readonly HoverStop[]) {
	const runs = flat([group]).flatMap((n) =>
		n.kind === "path" && n.part === "before" ? runsOf(n.d) : [],
	);
	// A step comes into a stop at the last value's height and leaves it at its own: of the
	// points a run passes through at one place across, the last is the value's.
	return runs
		.flatMap((run) => run.vertices.filter((p, i) => !atOneX(p, run.vertices[i + 1])))
		.flatMap((p) => {
			// The nearest stop, within the path's rounding: a neighbour may be nearly as near.
			const stop = stops.reduce<HoverStop | undefined>(
				(best, one) =>
					best === undefined || Math.abs(one.x - p.x) < Math.abs(best.x - p.x) ? one : best,
				stops[0],
			);
			return stop === undefined || Math.abs(stop.x - p.x) > PATH_SLACK ? [] : [{ stop, y: p.y }];
		});
}

/**
 * The points of each series' comparison period, as heights above `base`, keyed by the group's
 * series and the stop's bucket as the period before.
 */
function beforePoints(scene: Scene, base: number): Placed[] {
	const stops = stopsOf(scene);
	return of(scene, "series", "group").flatMap((group) =>
		beforeAtStops(group, stops).map(({ stop, y }) => ({
			key: beforeKey(pairKey(String(group.key), stop.key)),
			at: base - y,
		})),
	);
}

/**
 * A line chart's dots, each at its value's height on one scale, and each on its series' line (or
 * a dot of its own, where a value stands alone), the line held between its values by the way it
 * is drawn (`curve`); and each series' comparison period, its dashed
 * line through each of its values' heights on the same scale. Heights are read up from the zero
 * line when the axis takes zero in, else from the plot's top, where an axis that leaves zero out
 * still places every value on one scale.
 */
export function linesOffData(scene: Scene, table: TimeTable, curve?: Curve): string[] {
	const zero = zeroOf(scene);
	const base = zero ?? scene.plot.y;
	const stops = stopsOf(scene);
	const items = stops.flatMap((stop) => stop.items.map((item) => ({ stop, item })));
	const data = owed(scene, [...valuesOf(table), ...beforeOf(table)]);
	const marks = [
		...items.map(({ stop, item }) => ({ key: pairKey(item.key, stop.key), at: base - item.y })),
		...beforePoints(scene, base),
	];
	const groups = of(scene, "series", "group");
	const unlined = groups.flatMap((group) =>
		offItsLine(
			group,
			items.filter(({ item }) => item.key === group.key).map(({ item }) => item),
			curve,
		),
	);
	const lineless = items.filter(({ item }) => !groups.some((g) => g.key === item.key));
	const span = reach(withBefore(table.series), { reads: readsOf(table) });
	return [
		// The period before is read off a path, whose numbers are written to a tenth: a scale
		// that ends at such a point is off by that rounding too.
		...offScale(marks, data, {
			span,
			slack: 2 * PATH_SLACK,
			...(zero === undefined ? {} : { zero: 0 }),
			...axisUp(scene, base, readsOf(table)),
		}),
		...unlined,
		...lineless.map(({ item }) => `no line for ${item.key}`),
	];
}

/**
 * The table as a stack reads it: a missing value is zero where another series has a value at
 * that stop, so it is a band of no thickness there and the bands above rest on the one below.
 */
function asStacked(table: TimeTable): TimeTable {
	const some = table.x.buckets.map((_b, i) =>
		table.series.some((s) => settled(s.values[i] ?? null) !== null),
	);
	return {
		...table,
		series: table.series.map((s) => ({
			...s,
			values: some.map((filled, i) => settled(s.values[i] ?? null) ?? (filled ? 0 : null)),
		})),
	};
}

/** A stacked area's bands, each as thick at each stop as its value is large, a missing one as zero. */
export function bandsOffData(scene: Scene, given: TimeTable): string[] {
	const table = asStacked(given);
	const seen = new Set<string>();
	// A band drawn faint at a part-way end is drawn again, cut, in each part: read it once.
	const bands = of(scene, "band", "path").filter((band) => {
		const which = `${band.key ?? ""} ${band.d}`;
		const fresh = !seen.has(which);
		seen.add(which);
		return fresh;
	});
	const marks = stopsOf(scene).flatMap((stop) =>
		bands.flatMap((band) => {
			const ys = verticesAt(band.d, stop.x);
			const key = pairKey(band.key ?? "", stop.key);
			return ys.length === 0 ? [] : [{ key, at: Math.max(...ys) - Math.min(...ys) }];
		}),
	);
	return offScale(marks, owed(scene, valuesOf(table, Math.abs)), {
		zero: 0,
		// A thickness is two rounded heights apart, on a scale anchored at two more.
		slack: 3 * PATH_SLACK,
		span: stacksOf(table),
		...axisUp(scene, zeroOf(scene), readsOf(table)),
	});
}
