import { exactText } from "../data/digits";
import type { Percent } from "../data/format";
import { least, most } from "../data/range";
import type { Env, Header, Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { contentBox, LEAST_PLOT } from "../layout/frame";
import { MORE_ROOM } from "../marks/more";
import type { Box } from "../scene/types";
import { LINE, MARK, SPACE, TEXT } from "../theme";
import { foldOf } from "./flow-fold";
import { type Amount, type Graph, type GraphNode, shareIn } from "./flow-graph";
import { orderOf } from "./flow-order";
import { type Placed, placeNodes, type Ribbon, ribbonsOf } from "./flow-place";
import { footLines } from "./flow-unseen";

// Where a flow goes. Its stages are columns, left to right, across the picture less the room
// the last stage's labels take at its right. Every node is an upright bar, its height its
// throughput on one scale for every stage: the scale the fullest stage allows, with the gaps
// between its nodes taken out. A stage with more nodes than its height has room for folds its
// smallest into Other. With no room for a column of ribbons between two stages, or for two
// nodes in a stage, there is no layout: the chart is its header and its words.

/** How wide a node's bar is: wide enough to read as a bar, narrow beside the ribbons it joins. */
export const NODE = 8;

/**
 * The gap between two nodes of a stage: two labels stacked, so the labels of two nodes beside
 * each other, each set in the middle of its node, never touch however small the nodes are.
 */
const GAP = LINE.pair;

/** The room kept over the first node and under the last: half a label, so a label is never cut. */
const INSET = LINE.name / 2;

/** The most of the width the last stage's labels take at the right. */
const LABELS = 1 / 3;

/** What a flow's layout is read with: its header, its measure and percent writer, and its words. */
export type FlowRule = { header: Header; measure: Measure; percent: Percent; words: AllWords };

/**
 * A node's label in its pieces, each set after the one before in one line of text: its name,
 * its value (with the space before it, and "≥" before that when it is known only to be at
 * least that), and its share of the whole first stage (" · 33%"), when it has one. Other's name
 * says how many it holds, so it is written whole or not at all (`uncut`).
 */
export type Pieces = { name: string; value: string; share: string | undefined; uncut?: boolean };

/** A node's label in its pieces. */
export function piecesOf(node: GraphNode, at: { rule: FlowRule; whole: Amount }): Pieces {
	// The one start of a flow is all of the first stage: its share says nothing.
	const all = node.stage === 0 && node.size === at.whole.size;
	const share = all ? undefined : shareIn(node, at.whole);
	const value = exactText(node.value, node.digits, at.rule.measure);
	return {
		name: node.label,
		value: node.open ? ` ≥ ${value}` : ` ${value}`,
		share: share === undefined ? undefined : ` · ${at.rule.percent(share)}`,
		...(node.holds === undefined ? {} : { uncut: true }),
	};
}

/**
 * How wide a label is with the pieces it keeps: the name as a name, the value with a value's
 * weight, the share as the name is set (a run of one line of text keeps its size: a name's and
 * a value's are one).
 */
export function labelWidth(pieces: Pieces, env: Env): number {
	const share = pieces.share === undefined ? 0 : env.measure(pieces.share, TEXT.name);
	return env.measure(pieces.name, TEXT.name) + env.measure(pieces.value, TEXT.value) + share;
}

export type FlowLayout = {
	plot: Box;
	/** The nodes drawn, stage by stage, each stage top to bottom. */
	nodes: Placed[];
	ribbons: Ribbon[];
	/** The nodes given that fold into Other. */
	folded: GraphNode[];
	/** Where each stage's labels may run to: the next stage's nodes, or the picture's edge. */
	ends: number[];
	/** The middle of the line under the plot that names the links and nodes not drawn; none when everything given is drawn. */
	foot: number | undefined;
	/** How many lines the line under the plot takes: two where it needs them and the plot has room. */
	lines: number;
};

/** How many nodes a stage has room for: the gaps between them take no more than half its height. */
const mostIn = (height: number) => Math.floor(height / 2 / GAP) + 1;

/** Pixels for a size of one: the most every stage allows, its gaps and least heights taken out. */
function scaleOf(order: readonly (readonly GraphNode[])[], height: number): number {
	const each = order.flatMap((stage) => {
		const sizes = stage.reduce((sum, node) => sum + node.size, 0);
		const room = height - GAP * (stage.length - 1) - MARK.least * stage.length;
		return sizes > 0 ? [room / sizes] : [];
	});
	const scale = least(each);
	return Number.isFinite(scale) ? Math.max(0, scale) : 0;
}

/** The room the last stage's labels take at the right: the widest, a third of the width at most. */
function labelRoom(last: readonly GraphNode[], at: { rule: FlowRule; whole: Amount; env: Env }) {
	const widest = most(
		last.map((node) => labelWidth(piecesOf(node, at), at.env)),
		0,
	);
	// Rounded up, so the widest has its room whole however the sums round.
	return Math.min(Math.ceil(widest + SPACE.value), at.env.width * LABELS);
}

/**
 * The room under the plot for the line naming the links and nodes not drawn: none when there
 * are none; one line; or two where one name a reason fits only on two and the plot keeps the
 * least height a plot is drawn at.
 */
function footRoom(graph: Graph, at: { rule: FlowRule; env: Env; height: number }): number {
	if (graph.unseen.length + graph.unlinked.length === 0) return 0;
	const two = footLines({ graph, words: at.rule.words, env: at.env }) > 1;
	const room = MORE_ROOM + LINE.tick;
	return two && at.height - room >= LEAST_PLOT ? room : MORE_ROOM;
}

/**
 * Where a flow's nodes and ribbons go, and the line under them that names the links not drawn,
 * which takes its room from the plot; nothing when it has no room, or nothing to draw.
 */
export function layoutOf(graph: Graph, rule: FlowRule, env: Env): FlowLayout | undefined {
	const content = contentBox(env, rule.header);
	const under = footRoom(graph, { rule, env, height: content.height - 2 * INSET });
	const height = content.height - 2 * INSET - under;
	const room = mostIn(height);
	if (graph.stages < 2 || height < LEAST_PLOT || room < 2) return undefined;
	const fold = foldOf(graph, room, rule.words.holds);
	const last = fold.nodes.filter((node) => node.stage === graph.stages - 1);
	const right = labelRoom(last, { rule, whole: graph.whole, env });
	const plot = { x: 0, y: content.y + INSET, width: env.width - right, height };
	const step = (plot.width - NODE) / (graph.stages - 1);
	if (step - NODE < LEAST_PLOT) return undefined;
	const columns = Array.from({ length: graph.stages }, (_v, s) => plot.x + s * step);
	const order = orderOf(fold.nodes, fold.paths, graph.stages);
	const scale = scaleOf(order, height);
	const frame = { top: plot.y, height, columns, scale, gap: GAP, least: MARK.least };
	const nodes = placeNodes(order, fold.paths, frame).flat();
	return {
		plot,
		nodes,
		ribbons: ribbonsOf(nodes, fold.paths, scale),
		folded: fold.folded,
		ends: columns.map((_x, s) => columns[s + 1] ?? env.width),
		foot: under > 0 ? content.y + content.height - LINE.tick / 2 : undefined,
		lines: under > MORE_ROOM ? 2 : 1,
	};
}
