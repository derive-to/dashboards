import { type FlowData, pairKey, type Scene, type Value } from "../src/index";
import { noValueSaid, of } from "./scene";
import { offScale, runsOf } from "./scene-data";

// How a law reads a flow: what the data owes (each pair of nodes' links added up, each node's
// throughput, how many links had nothing to draw), worked out here from the links given and
// never with the chart's own code; and what the picture drew (each ribbon's two ends, each
// node's bar), read off the scene's marks by the keys they carry.

/** How far a place read off a path may be from the true one: a path's numbers are written to a tenth, at each edge. */
const PATH = 0.11;

/** What a flow's links owe the picture: each pair's links added up, and the links with nothing to draw. */
export type Owed = {
	pairs: Map<string, { from: string; to: string; value: number }>;
	/** Links with no value. */
	missing: number;
	/** Links below zero. */
	below: number;
	/** Links of zero, whatever else runs between their two nodes. */
	zero: number;
};

/** What a flow's links owe, read by the law's own rule: each link not drawn counted by itself. */
export function owedOf(flow: FlowData<Value>): Owed {
	const pairs = new Map<string, { from: string; to: string; value: number }>();
	const values = flow.links.map((link) =>
		link.value === null || Number.isNaN(link.value) ? null : link.value,
	);
	for (const [i, link] of flow.links.entries()) {
		const value = values[i] ?? null;
		if (value === null || value <= 0) continue;
		const key = pairKey(link.from, link.to);
		const before = pairs.get(key) ?? { from: link.from, to: link.to, value: 0 };
		pairs.set(key, { ...before, value: before.value + value });
	}
	return {
		pairs,
		missing: values.filter((v) => v === null).length,
		below: values.filter((v) => v !== null && v < 0).length,
		zero: values.filter((v) => v === 0).length,
	};
}

/** Each node's throughput: the larger of what flows into it and out of it. */
function throughputs(owed: Owed): Map<string, number> {
	const into = new Map<string, number>();
	const out = new Map<string, number>();
	for (const { from, to, value } of owed.pairs.values()) {
		out.set(from, (out.get(from) ?? 0) + value);
		into.set(to, (into.get(to) ?? 0) + value);
	}
	const keys = new Set([...into.keys(), ...out.keys()]);
	return new Map([...keys].map((key) => [key, Math.max(into.get(key) ?? 0, out.get(key) ?? 0)]));
}

/** One end of a ribbon: where it meets its node, and its top and bottom there. */
type End = { x: number; top: number; bottom: number };

/** A ribbon read off the picture: its key, and its two ends. */
type ReadRibbon = { key: string | undefined; left: End; right: End };

/** Every ribbon a scene draws, read off its path: its top runs out and its bottom runs back. */
function ribbonsIn(scene: Scene): ReadRibbon[] {
	return of(scene, "link", "path").map((path) => {
		const corners = runsOf(path.d)[0]?.vertices ?? [];
		const at = (i: number) => corners[i] ?? { x: Number.NaN, y: Number.NaN };
		return {
			key: path.key,
			left: { x: at(0).x, top: at(0).y, bottom: at(3).y },
			right: { x: at(1).x, top: at(1).y, bottom: at(2).y },
		};
	});
}

/** Every node's bar a scene draws, by its key. */
const barsIn = (scene: Scene) => of(scene, "bar", "rect");

/**
 * Every way the picture breaks "a ribbon is as thick as its value and a node as tall as its
 * throughput, on one scale": a ribbon thicker at one end than the other, and any ribbon or bar
 * off the one scale the rest are drawn on (`offScale`, with zero at no height and the least a
 * bar is drawn at).
 */
export function offOneScale(scene: Scene, owed: Owed): string[] {
	const ribbons = ribbonsIn(scene);
	const uneven = ribbons.flatMap((r) => {
		const [left, right] = [r.left.bottom - r.left.top, r.right.bottom - r.right.top];
		return Math.abs(left - right) <= PATH
			? []
			: [`${String(r.key)} is ${String(left)} and ${String(right)} thick`];
	});
	const marks = [
		...ribbons.map((r) => ({ key: r.key, at: r.left.bottom - r.left.top })),
		...barsIn(scene).map((bar) => ({ key: bar.key, at: bar.height })),
	];
	const data = [
		...[...owed.pairs.entries()].map(([key, pair]) => ({ key, value: pair.value })),
		...[...throughputs(owed).entries()].map(([key, value]) => ({ key, value })),
	];
	return [...uneven, ...offScale(marks, data, { zero: 0, least: 0.5, slack: PATH })];
}

/** The ribbons at one side of a bar, each read where it meets it. */
function sideOf(
	bar: { key?: string | undefined },
	ribbons: ReadonlyMap<string, ReadRibbon>,
	keys: readonly string[],
) {
	const own = bar.key ?? "";
	return {
		leave: keys.flatMap((other) => ribbons.get(pairKey(own, other))?.left ?? []),
		reach: keys.flatMap((other) => ribbons.get(pairKey(other, own))?.right ?? []),
	};
}

/** The ends that stray outside a bar's height or past its side, or overlap the end above them. */
function strayEnds(bar: { y: number; height: number }, ends: readonly End[]): string[] {
	const sorted = ends.toSorted((a, b) => a.top - b.top || a.bottom - b.bottom);
	return sorted.flatMap((end, i) => {
		const above = sorted[i - 1];
		const out = end.top < bar.y - PATH || end.bottom > bar.y + bar.height + PATH;
		const over = above !== undefined && end.top < above.bottom - PATH;
		return out || over ? [`an end at ${String(end.top)} to ${String(end.bottom)}`] : [];
	});
}

/**
 * Every node where the ribbons on one side do not stack inside its bar: an end outside the
 * bar's height, an end over the one above it, or an end that does not meet the bar's side
 * within two pixels. A ribbon whose key names no two bars is a failure too.
 */
export function unstacked(scene: Scene): string[] {
	const bars = barsIn(scene);
	const keys = bars.flatMap((bar) => (bar.key === undefined ? [] : [bar.key]));
	const ribbons = new Map(ribbonsIn(scene).map((r) => [r.key ?? "", r]));
	const joined = new Set(keys.flatMap((a) => keys.map((b) => pairKey(a, b))));
	const loose = [...ribbons.keys()]
		.filter((key) => !joined.has(key))
		.map((key) => `${key} joins no two bars`);
	return [
		...loose,
		...bars.flatMap((bar) => {
			const { leave, reach } = sideOf(bar, ribbons, keys);
			const far = [
				...leave.filter((end) => end.x < bar.x + bar.width || end.x > bar.x + bar.width + 2),
				...reach.filter((end) => end.x > bar.x || end.x < bar.x - 2),
			].map(() => `${String(bar.key)}: a ribbon away from its side`);
			return [...far, ...strayEnds(bar, leave), ...strayEnds(bar, reach)].map(
				(s) => `${String(bar.key)}: ${s}`,
			);
		}),
	];
}

/** Every bar outside the plot, and every two bars of one stage (one column) that overlap. */
export function crowded(scene: Scene): string[] {
	const { plot } = scene;
	const bars = barsIn(scene);
	const outside = bars.filter(
		(b) =>
			b.y < plot.y - 1e-6 ||
			b.y + b.height > plot.y + plot.height + 1e-6 ||
			b.x < plot.x ||
			b.x + b.width > plot.x + plot.width + 1e-6,
	);
	const columns = [...Map.groupBy(bars, (b) => b.x.toFixed(3)).values()];
	const overlapping = columns.flatMap((column) => {
		const sorted = column.toSorted((a, b) => a.y - b.y);
		return sorted
			.slice(1)
			.filter((bar, i) => bar.y < (sorted[i]?.y ?? 0) + (sorted[i]?.height ?? 0) - 1e-6);
	});
	return [...outside, ...overlapping].map((bar) => `${String(bar.key)} at ${String(bar.y)}`);
}

/** How many links a summary says were of a kind: 2 for "Zero: 2 paths."; none when it does not say. */
function countSaid(summary: string, what: string): number {
	const said = new RegExp(`${what}: (?<count>[\\d,]+) paths?\\.`, "u").exec(summary);
	return Number((said?.groups?.count ?? "0").replaceAll(",", ""));
}

/**
 * Every link given that is neither drawn, nor in a ribbon of the Other its end folded into (an
 * end named in `scene.left`), nor counted as not drawn: each pair owed a ribbon, and the
 * summary's counts of links with no value, below zero and of zero held to the law's own.
 */
export function unaccounted(scene: Scene, owed: Owed): string[] {
	const drawn = new Set(ribbonsIn(scene).map((r) => r.key));
	const folded = new Set((scene.left ?? []).map((thing) => thing.key));
	const lost = [...owed.pairs.entries()]
		.filter(([key, p]) => !drawn.has(key) && !folded.has(p.from) && !folded.has(p.to))
		.map(([, p]) => `${p.from} to ${p.to} is not drawn`);
	const said = {
		missing: noValueSaid(scene.summary, "path"),
		below: countSaid(scene.summary, "Below zero, not drawn"),
		zero: countSaid(scene.summary, "Zero"),
	};
	const wrong = (["missing", "below", "zero"] as const).filter((why) => said[why] !== owed[why]);
	return [
		...lost,
		...wrong.map((why) => `says ${String(said[why])} ${why}, not ${String(owed[why])}`),
	];
}
