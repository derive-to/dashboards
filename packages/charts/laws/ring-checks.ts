import { type ChordData, type Env, pairKey, type Scene, type Value } from "../src/index";
import { nearestStop, outlineHolds } from "../src/scene/nearest";
import { endTurn, flatten, foldOf, fromLine, type Owed } from "./ring-reads";
import { flat, of, stopsOf } from "./scene";

// What the laws of a chord and a loom both check, each a list of what is wrong: a stop stands
// with the marks it owes and finds one; every link has a stop whose outline is its ribbon's edge;
// every mark of the rings and every name lies in the plot; every link given has a cell of the
// reader's table. What is owed comes from the links given; where each thing's piece is keyed on
// each side (the same on a chord, apart on a loom's two halves) is the kind's own rule, given.

/** The key of a thing's piece where a link leaves it, and where a link reaches it. */
export type Ends = { from: (key: string) => string; to: (key: string) => string };

/** The ring an end of a ribbon lies on: its middle and the radius of its inner edge. */
type Ring = { cx: number; cy: number; inner: number };

/** The keys each stop must stand with, from the links owed: a piece's ribbons, a ribbon's two pieces. */
function owedAlone(links: readonly Owed[], ends: Ends): Map<string, Set<string>> {
	const owed = new Map<string, Set<string>>();
	const add = (key: string, also: string) =>
		owed.set(key, new Set([...(owed.get(key) ?? [key]), also]));
	for (const link of links) {
		const key = pairKey(link.from, link.to);
		const [from, to] = [ends.from(link.from), ends.to(link.to)];
		add(key, from);
		add(key, to);
		add(from, key);
		add(to, key);
	}
	return owed;
}

/** Each stop that does not stand with exactly the marks it owes, or finds no mark by its keys. */
export function unalone(scene: Scene, at: { links: readonly Owed[]; ends: Ends }): string[] {
	const owed = owedAlone(at.links, at.ends);
	const keys = new Set(
		flat(scene.nodes).flatMap((node) => (node.key === undefined ? [] : [node.key])),
	);
	return stopsOf(scene).flatMap((stop) => {
		const alone = new Set(stop.alone ?? [stop.key]);
		const want = owed.get(stop.key) ?? new Set([stop.key]);
		const same = alone.size === want.size && [...want].every((key) => alone.has(key));
		const finds = [...alone].some((key) => keys.has(key));
		return same && finds ? [] : [stop.key];
	});
}

/**
 * Each link with no stop of its key, or whose stop's outline strays from its ribbon's edge or
 * does not hold a point just inside the ribbon's first end. A ribbon too thin to hold a point
 * beside its end has its edge for an outline, and no inside to find.
 */
export function unfound(scene: Scene, at: { links: readonly Owed[]; ring: Ring }): string[] {
	const { ring } = at;
	const stops = new Map(stopsOf(scene).map((stop) => [stop.key, stop]));
	const ribbons = new Map(of(scene, "link", "path").map((path) => [path.key, path.d]));
	return at.links.flatMap((link) => {
		const key = pairKey(link.from, link.to);
		const d = ribbons.get(key) ?? "";
		const outline = stops.get(key)?.outline ?? [];
		const edge = flatten(d);
		const strays = outline.filter(([x, y]) => fromLine({ x, y }, edge) > 0.75);
		const leaves = endTurn(d, { ...ring, radius: ring.inner });
		const into = leaves === undefined ? 0 : (leaves.from + leaves.to) / 2;
		const thin = leaves === undefined || (leaves.to - leaves.from) * ring.inner < 4;
		const r = ring.inner - 1.5;
		const held =
			thin || outlineHolds(outline, ring.cx + r * Math.sin(into), ring.cy - r * Math.cos(into));
		return outline.length > 0 && strays.length === 0 && held ? [] : [`${link.from} to ${link.to}`];
	});
}

/** Every mark of the rings, every leader and every name's box that lies outside the plot. */
export function outsidePlot(scene: Scene, measure: Env["measure"]): string[] {
	const { plot } = scene;
	const out = (x: number, y: number) =>
		x < plot.x - 0.5 ||
		x > plot.x + plot.width + 0.5 ||
		y < plot.y - 0.5 ||
		y > plot.y + plot.height + 0.5;
	const paths = [
		...of(scene, "bar", "path"),
		...of(scene, "link", "path"),
		...of(scene, "leader", "path"),
	];
	const marks = paths.flatMap((path) =>
		flatten(path.d).some((p) => out(p.x, p.y)) ? [String(path.key)] : [],
	);
	const names = of(scene, "name", "text").flatMap((name) => {
		const width = measure(name.text, name);
		const x = name.anchor === "end" ? name.x - width : name.x;
		return out(x, name.y) || out(x + width, name.y) ? [name.text] : [];
	});
	return [...new Set(marks), ...names];
}

/** Each link given whose two ends have no cell of the reader's table, or whose cell says nothing. */
export function untabled(scene: Scene, data: ChordData<Value>): string[] {
	const matrix = scene.hover?.matrix;
	if (matrix === undefined) return [];
	const into = foldOf(scene);
	const rows = matrix.rows.map((row) => row.key);
	const cells = new Set(
		stopsOf(scene).flatMap((stop) => (stop.cell === undefined ? [] : [stop.cell.join(" ")])),
	);
	return data.links.flatMap((link) => {
		const row = rows.indexOf(into(link.from));
		const column = matrix.columns.findIndex((one) => one.key === into(link.to));
		if (row < 0 || column < 0) return [`${link.from} to ${link.to}: no cell`];
		const said =
			cells.has(`${String(row)} ${String(column)}`) || matrix.cell?.(row, column) !== undefined;
		return said ? [] : [`${link.from} to ${link.to}: says nothing`];
	});
}

/** Whether an outline goes round any room at all: a value too small for a number to widen a ribbon by has none. */
const hasRoom = (outline: readonly (readonly [number, number])[]) =>
	Math.abs(
		outline.reduce((sum, [x, y], i) => {
			const [nextX, nextY] = outline[(i + 1) % outline.length] ?? [x, y];
			return sum + x * nextY - nextX * y;
		}, 0),
	) > 1e-6;

/**
 * Each stop that a pointer at one of its own values' spots does not find: a ribbon drawn after a
 * ribbon lies on top there, or a ribbon's end meets a piece there, or the spot is outside it, so
 * a click aimed at that value opens another mark's row. A ribbon with no width has no spot of its own.
 */
export function misfound(scene: Scene): string[] {
	const hover = scene.hover;
	if (hover === undefined) return [];
	const seen = stopsOf(scene).filter((s) => s.outline === undefined || hasRoom(s.outline));
	return seen.flatMap((stop) =>
		stop.items.flatMap((item) => {
			const found = nearestStop(hover, item.x, item.y)?.key;
			return found === stop.key ? [] : [`${stop.key}, ${item.key}: finds ${String(found)}`];
		}),
	);
}
