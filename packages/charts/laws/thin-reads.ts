import { type Curve, pairKey, type Scene, type SceneNode } from "../src/index";
import { settled } from "./arbitraries";
import { owed, reach, readsOf, stacksOf, valuesOf, withBefore, zeroOf } from "./drawn";
import { flat, of, stopsOf } from "./scene";
import { offScale, PATH_SLACK, runsOf } from "./scene-data";
import { axisUp } from "./scene-ticks";

// What a chart of more points than pixels draws, read off its scene: how many points each of
// its paths passes through, whether each of those is one of its series' own values, and
// whether every pixel column still shows the least and the most of the values in it. A value's
// place is where a pointer finds it (its stop's item), which every bucket keeps; the law of
// heights holds those to the data.

type At = { x: number; y: number };

/**
 * The most points an unbroken piece of a line keeps in one pixel column: its first, its least,
 * its most and its last. Stated here apart from `src`.
 */
export const EACH = 4;
/** The most places an unbroken piece of a band keeps in one pixel column: its first and last, and the least and most of each of its two edges. */
export const EACH_BAND = 6;
/** The most pieces of one line a pixel column holds: one coming in, one going out, and two that begin and end inside it. */
export const PIECES = 4;
/** The most pieces of one band a pixel column holds: one coming in, one going out, and for each of its two edges two that begin and end inside it. */
export const PIECES_BAND = 6;

/** How many pixel columns a plot spans. */
export const columnsOf = (scene: Scene) =>
	Math.floor(scene.plot.x + scene.plot.width) - Math.floor(scene.plot.x) + 1;

/** A place across as a path writes it: to a tenth. */
const written = (x: number) => Math.round(x * 10);

/** Some points by the place across a path writes them at. */
function byPlace(points: readonly At[]): Map<number, At[]> {
	const places = new Map<number, At[]>();
	for (const point of points) {
		const at = written(point.x);
		places.set(at, [...(places.get(at) ?? []), point]);
	}
	return places;
}

/** Whether some points, by place, hold one at a point: within a path's rounding of it. */
function holds(places: ReadonlyMap<number, At[]>, point: At): boolean {
	const at = written(point.x);
	return [at - 1, at, at + 1].some((near) =>
		(places.get(near) ?? []).some(
			(one) => Math.abs(one.x - point.x) <= PATH_SLACK && Math.abs(one.y - point.y) <= PATH_SLACK,
		),
	);
}

/** Where a series' values are found, bucket by bucket: its item at each stop that has one. */
const foundAt = (scene: Scene, key: string): At[] =>
	stopsOf(scene).flatMap((stop) =>
		stop.items.flatMap((item) => (item.key === key ? [{ x: item.x, y: item.y }] : [])),
	);

/** The paths of some parts among some nodes, each once: a band drawn again in a faint copy is one band. */
function pathsIn(nodes: readonly SceneNode[], parts: readonly string[]): string[] {
	const ds = flat(nodes).flatMap((n) =>
		n.kind === "path" && parts.includes(n.part ?? "") ? [n.d] : [],
	);
	return [...new Set(ds)];
}

/** Every point some paths pass through, and every dot's centre among some nodes. */
function passedBy(ds: readonly string[], nodes: readonly SceneNode[]): At[] {
	const dots = flat(nodes).flatMap((n) => (n.kind === "circle" ? [{ x: n.cx, y: n.cy }] : []));
	return [...ds.flatMap((d) => runsOf(d).flatMap((run) => run.vertices)), ...dots];
}

/**
 * Whether a point a path passes through is a step's corner: at the height the line came from,
 * at the place across it goes to.
 */
function corner(vertices: readonly At[], i: number): boolean {
	const [before, own, after] = [vertices[i - 1], vertices[i], vertices[i + 1]];
	if (before === undefined || own === undefined || after === undefined) return false;
	return Math.abs(own.y - before.y) <= PATH_SLACK && Math.abs(own.x - after.x) <= PATH_SLACK;
}

/** Every point some paths pass through that is none of the values' points, nor (on a line in steps) a step's corner. */
function unowed(ds: readonly string[], values: readonly At[], curve: Curve): At[] {
	const places = byPlace(values);
	return ds.flatMap((d) =>
		runsOf(d).flatMap((run) =>
			run.vertices.filter(
				(vertex, i) => !holds(places, vertex) && !(curve === "step" && corner(run.vertices, i)),
			),
		),
	);
}

/** The least and the most height of some points in each column `step` pixels wide, by the column. */
function reaches(
	points: readonly At[],
	step: number,
): Map<number, { least: number; most: number }> {
	const columns = new Map<number, { least: number; most: number }>();
	for (const point of points) {
		const column = Math.floor(point.x / step);
		const so = columns.get(column) ?? { least: point.y, most: point.y };
		columns.set(column, { least: Math.min(so.least, point.y), most: Math.max(so.most, point.y) });
	}
	return columns;
}

/**
 * Every pixel column where the points drawn do not reach as far as the values there: its least
 * or its most is missing from the picture. `values` are all of a series' points, `drawn` those
 * of them a path passes through or a dot stands at.
 */
function shortColumns(values: readonly At[], drawn: readonly At[], step = 1): string[] {
	const shown = reaches(drawn, step);
	return [...reaches(values, step)].flatMap(([column, due]) => {
		const got = shown.get(column);
		const whole =
			got !== undefined &&
			Math.abs(got.least - due.least) <= PATH_SLACK &&
			Math.abs(got.most - due.most) <= PATH_SLACK;
		return whole
			? []
			: [
					`column ${String(column)} shows ${JSON.stringify(got)}, its values ${JSON.stringify(due)}`,
				];
	});
}

/** The paths that pass through more points than they may: by how many they pass through. */
function crowded(ds: readonly string[], most: number): string[] {
	return ds.flatMap((d) => {
		const count = runsOf(d).reduce((sum, run) => sum + run.vertices.length, 0);
		return count <= most ? [] : [`a path through ${String(count)} points, ${String(most)} at most`];
	});
}

/**
 * What a thinned mark is held to: how its line bends, the most points one of its paths may pass
 * through, and how many pixels wide a column it keeps the least and most of is (one, unless the
 * mark budget asks for wider).
 */
export type Thin = { curve: Curve; most: number; step?: number };

/**
 * Every way a series' line breaks "a few points to a pixel column, each one a value's, and every
 * column's least and most among them": a path through too many points (`most`); a point of a
 * path that is no value of the series (a step's corner aside); a pixel column whose least or
 * most value no path passes through and no dot stands at.
 */
export function lineThinOff(scene: Scene, key: string, how: Thin): string[] {
	const group = of(scene, "series", "group").filter((one) => one.key === key);
	const values = foundAt(scene, key);
	const ds = pathsIn(group, ["line"]);
	const places = byPlace(passedBy(ds, group));
	const drawn = values.filter((value) => holds(places, value));
	return [
		...crowded([...ds, ...pathsIn(group, ["before"])], how.most),
		...unowed(ds, values, how.curve).map(
			(p) => `${key} passes through ${String(p.x)}, ${String(p.y)}, no value of its own`,
		),
		...shortColumns(values, drawn),
	];
}

/**
 * Every way a series' band breaks the same rule along its upper edge, where its values are
 * found: a band through too many points, or a pixel column whose least or most the band's
 * edge does not pass through. A band's lower edge is the band under it, or zero.
 */
export function bandThinOff(scene: Scene, key: string, how: Thin): string[] {
	const bands = of(scene, "band", "path").filter((band) => band.key === key);
	const ds = pathsIn(bands, ["band"]);
	const values = foundAt(scene, key);
	const places = byPlace(passedBy(ds, []));
	const drawn = values.filter((value) => holds(places, value));
	return [...crowded(ds, how.most), ...shortColumns(values, drawn, how.step)];
}

/** A table over time as these laws read it. */
type Table = Parameters<typeof valuesOf>[0];

/** Each value found at a stop as a height above `base`, keyed by its series and its bucket. */
const foundUp = (scene: Scene, base: number) =>
	stopsOf(scene).flatMap((stop) =>
		stop.items.map((item) => ({ key: pairKey(item.key, stop.key), at: base - item.y })),
	);

/**
 * Every value of a long line chart a pointer finds off its height: each bucket's own value on
 * one scale with the numbers on the axis, however few of them the line passes through.
 */
export function foundOffScale(scene: Scene, table: Table): string[] {
	const zero = zeroOf(scene);
	const base = zero ?? scene.plot.y;
	return offScale(foundUp(scene, base), owed(scene, valuesOf(table)), {
		span: reach(withBefore(table.series), { reads: readsOf(table) }),
		...(zero === undefined ? {} : { zero: 0 }),
		...axisUp(scene, base, readsOf(table)),
	});
}

/**
 * Every band of a long stacked area whose value a pointer finds at the wrong thickness: each
 * value is found at its band's upper edge, so a band is as thick at a bucket as from there
 * down to the edge found under it (the series before it that has a value there, else zero).
 */
export function foundOffStack(scene: Scene, table: Table): string[] {
	const zero = zeroOf(scene);
	if (zero === undefined) return owed(scene, valuesOf(table)).length === 0 ? [] : ["no zero line"];
	const order = new Map(table.series.map((s, i) => [s.key, i]));
	const marks = stopsOf(scene).flatMap((stop) => {
		const stack = stop.items.toSorted((a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0));
		return stack.map((item, i) => ({
			key: pairKey(item.key, stop.key),
			at: (stack[i - 1]?.y ?? zero) - item.y,
		}));
	});
	return offScale(marks, owed(scene, valuesOf(table)), {
		zero: 0,
		span: stacksOf(table),
		...axisUp(scene, zero, readsOf(table)),
	});
}

/**
 * Every bucket a pointer does not find as the data has it: a stop for each bucket, by its
 * name, holding each series' value there as its measure writes it, and no value it has not.
 */
export function stopsOff(scene: Scene, table: Table): string[] {
	const stops = new Map(stopsOf(scene).map((stop) => [stop.key, stop]));
	// A chart that is its header alone (no room, or nothing to draw) has no stops and owes none.
	const buckets = owed(scene, table.x.buckets);
	return buckets.flatMap((bucket, i) => {
		const stop = stops.get(bucket.label);
		if (stop === undefined) return [`no stop for ${bucket.label}`];
		const said = stop.items.map((item) => `${item.key} ${item.value}`).toSorted();
		const owes = table.series
			.flatMap((s) => {
				const value = settled(s.values[i] ?? null);
				return value === null ? [] : [`${s.key} ${s.measure.text(value)}`];
			})
			.toSorted();
		return JSON.stringify(said) === JSON.stringify(owes)
			? []
			: [`${bucket.label} says ${said.join(", ")}, owed ${owes.join(", ")}`];
	});
}
