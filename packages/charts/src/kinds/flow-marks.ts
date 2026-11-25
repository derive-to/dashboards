import type { Env } from "../data/types";
import { pathRound } from "../scene/markup";
import { BAD, GOOD } from "../scene/paint";
import type { Paint, SceneNode } from "../scene/types";
import { GREEN, MARK, MUTED, OTHER, PALETTE, seriesPaint } from "../theme";
import type { FlowTone } from "./flow-data";
import type { Amount } from "./flow-graph";
import { type FlowLayout, type FlowRule, NODE } from "./flow-layout";
import type { Placed, Ribbon } from "./flow-place";

// A flow's marks: a ribbon for each path, a tint of the colour of the node it leaves, so the eye
// follows a colour from left to right, and a solid bar for each node (their labels are in
// `flow-labels.ts`). A ribbon is parted from the bars at its ends by a hair of the surface.
// Every node wears the chart's own colour unless it stands for an outcome (good, bad or
// neither, in the house's colours for those) or is Other, which is grey; a node all of whose
// sources wear one colour wears it too, so an outcome's colour runs on to its ends; asked to,
// the nodes of the second stage take palette places in order, top to bottom, skipping green
// when good and bad are drawn too, since green beside them would read as better.

/** What a flow's marks are drawn with. */
export type FlowAt = {
	layout: FlowLayout;
	rule: FlowRule;
	/** The whole first stage, which every share is of. */
	whole: Amount;
	/** The chart's own colour. */
	own: Paint;
	/** Each node's colour, by key. */
	paints: ReadonlyMap<string, Paint>;
	env: Env;
};

/** A node's colour: the one worked out for it, else the chart's own. */
export const colorOf = (node: { key: string }, at: Pick<FlowAt, "paints" | "own">): Paint =>
	at.paints.get(node.key) ?? at.own;

/** The house's colour of an outcome: green better, red worse, grey neither. */
const TONED: Record<FlowTone, Paint> = { good: GOOD, bad: BAD, neutral: MUTED };

/** Every outcome a node may stand for. */
const TONES: readonly FlowTone[] = ["good", "bad", "neutral"];

/**
 * The outcome a node's colour stands for, by its colour: what a node of an outcome brings, and
 * what a node all of whose sources wear it wears too. None for any other colour.
 */
export function toneOf(
	node: { key: string },
	at: Pick<FlowAt, "paints" | "own">,
): FlowTone | undefined {
	const paint = colorOf(node, at);
	return TONES.find((tone) => TONED[tone] === paint);
}

/** The colour a node brings whatever the chart asks: its outcome's, or Other's grey. */
const broughtOf = (node: Placed): Paint | undefined =>
	node.tone === undefined ? (node.holds === undefined ? undefined : OTHER) : TONED[node.tone];

/**
 * The colours the second stage's nodes take, top to bottom: the palette's places after the
 * chart's own, less green when good and bad are drawn beside them. Past these, grey.
 */
const branchPaints = (slot: number, toned: boolean) =>
	Array.from({ length: PALETTE - 1 }, (_v, i) => seriesPaint(slot + 1 + i)).filter(
		(paint) => !toned || paint !== seriesPaint(GREEN),
	);

/** The one colour every node a node came from wears, when they all wear one. */
function sharedOf(parents: readonly Ribbon[], paints: ReadonlyMap<string, Paint>) {
	const worn = new Set(parents.map((ribbon) => paints.get(ribbon.from.key)));
	const [one] = worn;
	return worn.size === 1 ? one : undefined;
}

/**
 * Each node's colour: what it brings (its outcome's, Other's grey); else, asked for
 * `branches`, a palette place for each node of the second stage, top to bottom (not green
 * beside good and bad); else the
 * colour every node it came from wears, so a branch keeps its colour to its ends; else the
 * chart's own, where branches meet.
 */
export function nodePaints(
	layout: FlowLayout,
	at: { own: Paint; slot: number; branches: boolean; toned: boolean },
): Map<string, Paint> {
	const paints = new Map<string, Paint>();
	const into = Map.groupBy(layout.ribbons, (ribbon) => ribbon.to.key);
	const branches = branchPaints(at.slot, at.toned);
	let place = 0;
	for (const node of layout.nodes) {
		const branched = at.branches && node.stage === 1;
		const branch = branched ? (branches[place] ?? OTHER) : undefined;
		if (branched) place += 1;
		const shared = sharedOf(into.get(node.key) ?? [], paints);
		paints.set(node.key, broughtOf(node) ?? branch ?? shared ?? at.own);
	}
	return paints;
}

/** A ribbon's outline: a smooth curve along its top, down its far end, a curve back along its bottom. */
function ribbonPath(ribbon: Ribbon): string {
	const x0 = ribbon.from.x + NODE + MARK.hair;
	const x1 = ribbon.to.x - MARK.hair;
	const mid = pathRound((x0 + x1) / 2);
	const [a, b] = [pathRound(x0), pathRound(x1)];
	const { y0, y1, thick } = ribbon;
	const [top0, top1] = [pathRound(y0), pathRound(y1)];
	const [low0, low1] = [pathRound(y0 + thick), pathRound(y1 + thick)];
	return `M${a},${top0}C${mid},${top0} ${mid},${top1} ${b},${top1}L${b},${low1}C${mid},${low1} ${mid},${low0} ${a},${low0}Z`;
}

/**
 * How many pieces a ribbon's outline takes along each edge: a straight piece strays from the
 * curve by about a two-hundredth of how far the ribbon falls, a quarter of a pixel at most in
 * a plot of any height a flow is drawn at.
 */
const PIECES = 24;

/**
 * A ribbon's outline as points: along its top from the node it leaves, then back along its
 * bottom, on the curve its path draws (each control point halfway across, so a point a share
 * `t` along it stands at these places). What a pointer finds it inside, and what lights.
 */
export function ribbonOutline(ribbon: Ribbon): [number, number][] {
	const x0 = ribbon.from.x + NODE + MARK.hair;
	const x1 = ribbon.to.x - MARK.hair;
	const along = Array.from({ length: PIECES + 1 }, (_v, i) => i / PIECES);
	const at = (t: number, down: number): [number, number] => [
		x0 + (x1 - x0) * (1.5 * t - 1.5 * t * t + t * t * t),
		ribbon.y0 + (ribbon.y1 - ribbon.y0) * (3 * t * t - 2 * t * t * t) + down,
	];
	return [...along.map((t) => at(t, 0)), ...along.toReversed().map((t) => at(t, ribbon.thick))];
}

/** Every ribbon, a tint of the colour of the node it leaves. */
export const ribbonNodes = (at: FlowAt): SceneNode[] =>
	at.layout.ribbons.map((ribbon) => ({
		kind: "path",
		part: "link",
		key: ribbon.path.key,
		d: ribbonPath(ribbon),
		fill: colorOf(ribbon.from, at),
		opacity: MARK.areaFill,
	}));

/** Every node's bar. */
export const barNodes = (at: FlowAt): SceneNode[] =>
	at.layout.nodes.map((node) => ({
		kind: "rect",
		part: "bar",
		key: node.key,
		x: node.x,
		y: node.y,
		width: NODE,
		height: node.height,
		fill: colorOf(node, at),
	}));
