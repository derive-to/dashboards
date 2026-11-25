import { most } from "../data/range";
import { textOrder } from "../data/rows";
import { dodge } from "../layout/dodge";
import type { GraphNode, SizedPath } from "./flow-graph";

// Where each node of a flow stands, and where each ribbon runs. The first stage is stacked in
// the middle of the plot; each later node wants to stand level with the ribbons that come into
// it, and the nodes of a stage are then set as near those places as the gap between them
// allows (`dodge`, the exact least-squares answer, not a simulation). At every node the ribbons
// leave in the order of the nodes they go to and arrive in the order of the nodes they come
// from, so no two cross at a node, stacked in its middle.

/** A node placed: its left edge, its top, and its height. */
export type Placed = GraphNode & { x: number; y: number; height: number };

/** A ribbon: its path, its two nodes, how thick it is, and where its top is at each end. */
export type Ribbon = {
	path: SizedPath;
	from: Placed;
	to: Placed;
	thick: number;
	/** Its top at the node it leaves, and at the node it reaches. */
	y0: number;
	y1: number;
};

/** What the nodes are placed with: the plot's top and height, each stage's left edge, the scale, and the gap and least height. */
export type Frame = {
	top: number;
	height: number;
	columns: readonly number[];
	/** Pixels for a size of one. */
	scale: number;
	gap: number;
	least: number;
};

/** A node's height: its size on the scale, never less than the least a mark with a value is drawn at. */
const heightOf = (node: GraphNode, frame: Frame) => Math.max(node.size * frame.scale, frame.least);

/** The first stage, stacked in the middle of the plot. */
function firstStage(stage: readonly GraphNode[], frame: Frame): Placed[] {
	const heights = stage.map((node) => heightOf(node, frame));
	const whole = heights.reduce((sum, h) => sum + h, 0) + frame.gap * (stage.length - 1);
	let y = frame.top + (frame.height - whole) / 2;
	return stage.map((node, i) => {
		const height = heights[i] ?? 0;
		const placed = { ...node, x: frame.columns[0] ?? 0, y, height };
		y += height + frame.gap;
		return placed;
	});
}

/** The middle of each ribbon where it leaves a placed node, its ribbons in the order of `ahead`. */
function leaving(node: Placed, out: readonly SizedPath[], at: { scale: number }) {
	const thick = out.map((path) => path.size * at.scale);
	let y = node.y + (node.height - thick.reduce((sum, t) => sum + t, 0)) / 2;
	return out.map((path, i) => {
		const t = thick[i] ?? 0;
		const middle = y + t / 2;
		y += t;
		return [path.key, middle] as const;
	});
}

/** A later stage, each node as near the middle of what flows into it as the gap allows. */
function laterStage(
	stage: readonly GraphNode[],
	into: ReadonlyMap<string, readonly SizedPath[]>,
	at: { frame: Frame; middles: ReadonlyMap<string, number>; s: number },
): Placed[] {
	const { frame, middles } = at;
	const wanted = stage.map((node) => {
		const paths = into.get(node.key) ?? [];
		const weight = paths.reduce((sum, path) => sum + path.size, 0);
		const pull = paths.reduce((sum, path) => sum + path.size * (middles.get(path.key) ?? 0), 0);
		return weight > 0 ? pull / weight : frame.top + frame.height / 2;
	});
	// Other stays last: it wants no higher place than any node of its stage.
	const lowest = most(wanted);
	const heights = stage.map((node) => heightOf(node, frame));
	const centres = dodge(
		stage.map((node, i) => ({
			at: node.holds === undefined ? (wanted[i] ?? 0) : lowest,
			size: heights[i] ?? 0,
		})),
		{ min: frame.top, max: frame.top + frame.height, gap: frame.gap },
	);
	return stage.map((node, i) => {
		const height = heights[i] ?? 0;
		return { ...node, x: frame.columns[at.s] ?? 0, y: (centres[i] ?? 0) - height / 2, height };
	});
}

/** Every node placed, stage by stage, each stage top to bottom. */
export function placeNodes(
	order: readonly (readonly GraphNode[])[],
	paths: readonly SizedPath[],
	frame: Frame,
): Placed[][] {
	const into = Map.groupBy(paths, (path) => path.to);
	const out = Map.groupBy(paths, (path) => path.from);
	// Before a stage is placed, a ribbon leaves for it in the order the sweeps left its nodes in.
	const rank = new Map(
		order.flatMap((stage) => stage.map((node, i) => [node.key, i / stage.length] as const)),
	);
	const stageOf = new Map(order.flatMap((stage, s) => stage.map((node) => [node.key, s] as const)));
	const ahead = (a: SizedPath, b: SizedPath) =>
		(rank.get(a.to) ?? 0) - (rank.get(b.to) ?? 0) ||
		(stageOf.get(a.to) ?? 0) - (stageOf.get(b.to) ?? 0) ||
		textOrder(a.to, b.to);
	const middles = new Map<string, number>();
	const placed: Placed[][] = [];
	for (const [s, stage] of order.entries()) {
		const done =
			s === 0 ? firstStage(stage, frame) : laterStage(stage, into, { frame, middles, s });
		const sortedDone = done.toSorted((a, b) => a.y - b.y);
		for (const node of sortedDone)
			for (const [key, y] of leaving(node, (out.get(node.key) ?? []).toSorted(ahead), frame))
				middles.set(key, y);
		placed.push(sortedDone);
	}
	return placed;
}

/** The ribbons at one side of a node, in the order of the nodes at their other ends, stacked in its middle. */
function stacked(
	node: Placed,
	paths: readonly SizedPath[],
	at: { other: (path: SizedPath) => Placed | undefined; scale: number },
): Map<string, number> {
	const ends = paths.flatMap((path) => {
		const other = at.other(path);
		return other === undefined ? [] : [{ path, other }];
	});
	const order = ends.toSorted(
		(a, b) =>
			a.other.y + a.other.height / 2 - (b.other.y + b.other.height / 2) ||
			a.other.stage - b.other.stage ||
			textOrder(a.other.key, b.other.key),
	);
	const whole = order.reduce((sum, { path }) => sum + path.size * at.scale, 0);
	let y = node.y + (node.height - whole) / 2;
	return new Map(
		order.map(({ path }) => {
			const top = y;
			y += path.size * at.scale;
			return [path.key, top] as const;
		}),
	);
}

/** Every ribbon, from its node's right edge to the next node's left, in the order of the paths. */
export function ribbonsOf(
	placed: readonly Placed[],
	paths: readonly SizedPath[],
	scale: number,
): Ribbon[] {
	const byKey = new Map(placed.map((node) => [node.key, node]));
	const into = Map.groupBy(paths, (path) => path.to);
	const out = Map.groupBy(paths, (path) => path.from);
	const tops = { leave: new Map<string, number>(), reach: new Map<string, number>() };
	for (const node of placed) {
		const leave = stacked(node, out.get(node.key) ?? [], { other: (p) => byKey.get(p.to), scale });
		const reach = stacked(node, into.get(node.key) ?? [], {
			other: (p) => byKey.get(p.from),
			scale,
		});
		for (const [key, y] of leave) tops.leave.set(key, y);
		for (const [key, y] of reach) tops.reach.set(key, y);
	}
	return paths.flatMap((path) => {
		const from = byKey.get(path.from);
		const to = byKey.get(path.to);
		const y0 = tops.leave.get(path.key);
		const y1 = tops.reach.get(path.key);
		if (from === undefined || to === undefined || y0 === undefined || y1 === undefined) return [];
		return [{ path, from, to, thick: path.size * scale, y0, y1 }];
	});
}
