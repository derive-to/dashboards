import { type ChordData, pairKey, type Scene, type Value } from "../src/index";
import { leftKeys } from "./scene";
import { runsOf } from "./scene-data";

// How a law reads a ring: what the data owes (each thing's amounts, the links between two things
// and those from a thing to itself, added up as the chart folds them), worked out here from the
// links given and never with the chart's own code; and what the picture drew (each piece's turn
// round its ring, each ribbon's two ends), read off the scene's paths by the keys they carry,
// each ring's middle found from its pieces' own edges.

type Vertex = { x: number; y: number };

/** A link the data owes a mark to, or a stay: its two ends, and its value above zero. */
export type Owed = { from: string; to: string; value: number };

/** A value as a chart reads it: a number that is not finite is missing. */
const read = (value: Value) => (value === null || !Number.isFinite(value) ? null : value);

/** The links above zero, each end moved into Other where the picture folded it. */
export function owedLinks(data: ChordData<Value>, into: (key: string) => string): Owed[] {
	const pairs = new Map<string, Owed>();
	for (const link of data.links) {
		const value = read(link.value);
		if (value === null || value <= 0) continue;
		const from = into(link.from);
		const to = into(link.to);
		const key = pairKey(from, to);
		pairs.set(key, { from, to, value: (pairs.get(key)?.value ?? 0) + value });
	}
	return [...pairs.values()];
}

/**
 * Where each thing stands in the picture: by its own key, or by Other's, where it is named in
 * what the picture had no room for. The Other a chart makes is keyed apart from any name.
 */
export function foldOf(scene: Scene): (key: string) => string {
	const left = new Set(leftKeys(scene));
	return (key) => (left.has(key) ? pairKey("other", "") : key);
}

/** A circle through some points, found by least squares: its middle and its radius. */
export function circleOf(points: readonly Vertex[]): { cx: number; cy: number; r: number } {
	const n = Math.max(1, points.length);
	const mx = points.reduce((sum, p) => sum + p.x, 0) / n;
	const my = points.reduce((sum, p) => sum + p.y, 0) / n;
	const moved = points.map((p) => ({
		x: p.x - mx,
		y: p.y - my,
		z: (p.x - mx) ** 2 + (p.y - my) ** 2,
	}));
	const sum = (f: (p: (typeof moved)[number]) => number) => moved.reduce((s, p) => s + f(p), 0);
	const [a, b, c] = [sum((p) => p.x * p.x), sum((p) => p.x * p.y), sum((p) => p.y * p.y)];
	const [d, e] = [sum((p) => p.x * p.z), sum((p) => p.y * p.z)];
	const det = a * c - b * b;
	const ux = (d * c - e * b) / (2 * det);
	const uy = (a * e - b * d) / (2 * det);
	const r = Math.sqrt(sum((p) => (p.x - ux) ** 2 + (p.y - uy) ** 2) / n);
	return { cx: ux + mx, cy: uy + my, r };
}

/** A point's angle about a middle, clockwise from twelve o'clock, from nothing up to a whole turn. */
export const angleOf = (p: Vertex, at: { cx: number; cy: number }) => {
	const angle = Math.atan2(p.x - at.cx, at.cy - p.y);
	return angle < 0 ? angle + 2 * Math.PI : angle;
};

/** A piece's path read: the points along its outer edge, and along its inner. */
export function pieceEdges(d: string): { outer: Vertex[]; inner: Vertex[] } {
	const [run] = runsOf(d);
	if (run === undefined) return { outer: [], inner: [] };
	const turn = run.straight.indexOf(true, 1);
	return { outer: run.vertices.slice(0, turn), inner: run.vertices.slice(turn) };
}

/** The ring some pieces stand on: its middle, from their outer edges, and its two radii. */
export function ringOf(ds: readonly string[]) {
	const edges = ds.map((d) => pieceEdges(d));
	const { cx, cy, r } = circleOf(edges.flatMap((edge) => edge.outer));
	const inner = edges.flatMap((edge) => edge.inner);
	const r2 =
		inner.reduce((sum, p) => sum + Math.hypot(p.x - cx, p.y - cy), 0) / Math.max(1, inner.length);
	return { cx, cy, outer: r, inner: r2 };
}

/** A piece's turn round its ring: from the angle its outer edge starts at to the one it ends at. */
export function pieceTurn(d: string, at: { cx: number; cy: number }): { from: number; to: number } {
	const { outer } = pieceEdges(d);
	const first = outer[0] ?? { x: 0, y: 0 };
	const last = outer.at(-1) ?? first;
	return { from: angleOf(first, at), to: angleOf(last, at) };
}

/** The angles a ribbon's path passes through at a radius about a middle: one of its ends. */
export function endTurn(
	d: string,
	at: { cx: number; cy: number; radius: number },
): { from: number; to: number } | undefined {
	const points = (runsOf(d)[0]?.vertices ?? []).filter(
		(p) => Math.abs(Math.hypot(p.x - at.cx, p.y - at.cy) - at.radius) < 1.5,
	);
	if (points.length === 0) return undefined;
	const angles = points.map((p) => angleOf(p, at));
	return { from: Math.min(...angles), to: Math.max(...angles) };
}

/** A path of a move and curves as the points along it, each curve cut in many straight pieces. */
export function flatten(d: string): Vertex[] {
	const every = runsOf(d)[0]?.every ?? [];
	const [start] = every;
	if (start === undefined) return [];
	const points: Vertex[] = [start];
	for (let i = 1; i + 2 < every.length; i += 3) {
		const a = every[i - 1] ?? start;
		const [b = a, c = a, e = a] = [every[i], every[i + 1], every[i + 2]];
		for (let k = 1; k <= 32; k++) {
			const t = k / 32;
			const s = 1 - t;
			const w = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t] as const;
			points.push({
				x: w[0] * a.x + w[1] * b.x + w[2] * c.x + w[3] * e.x,
				y: w[0] * a.y + w[1] * b.y + w[2] * c.y + w[3] * e.y,
			});
		}
	}
	return points;
}

/** How far a point is from a line through some points in turn. */
export function fromLine(p: Vertex, line: readonly Vertex[]): number {
	let best = Number.POSITIVE_INFINITY;
	for (let i = 1; i < line.length; i++) {
		const a = line[i - 1] ?? p;
		const b = line[i] ?? p;
		const along = { x: b.x - a.x, y: b.y - a.y };
		const length = along.x ** 2 + along.y ** 2;
		const t = length === 0 ? 0 : ((p.x - a.x) * along.x + (p.y - a.y) * along.y) / length;
		const share = Math.max(0, Math.min(1, t));
		best = Math.min(best, Math.hypot(p.x - (a.x + share * along.x), p.y - (a.y + share * along.y)));
	}
	return best;
}
