import { type Checked, checkInput, HEADER, keysOf } from "../data/clean";
import { percentText } from "../data/format";
import { type Kept, once } from "../data/remember";
import { byKey, refuseTwins } from "../data/rows";
import type { Env, Header, Measure, ValueIn } from "../data/types";
import { type AllWords, wordsOf } from "../data/words";
import { bare, headerNodes } from "../layout/frame";
import { leftOf, unseenOf } from "../marks/more";
import type { Paint, Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { type Cleaned, cleaned, type FlowData as Given } from "./flow-data";
import { type Graph, graphOf } from "./flow-graph";
import { labelNodes, namedKeys } from "./flow-labels";
import { type FlowLayout, layoutOf } from "./flow-layout";
import { barNodes, type FlowAt, namedPaints, ribbonNodes } from "./flow-marks";
import { footNodes, unseenKeys, unseenRows } from "./flow-unseen";
import { columnsOf, describeFlow, stopsOf } from "./flow-words";

// A flow: where a quantity goes, stage by stage. Each node is an upright bar as tall as what
// passes through it, on one scale for every stage; each path is a ribbon as thick as what took
// it, on the same scale, from one node's right edge to the next one's left, in a tint of the
// colour of the node it leaves. Stages are columns, a node's stage its longest path from a
// start. Beside each node, its name, its value and its share of the whole first stage, as many
// of those as fit. When a stage has more nodes than its height has room for, its smallest fold
// into Other, which says how many it holds; with no room for that, or for the ribbons between
// two stages, the chart is its header and its words, and says it is too small to draw. A colour
// is drawn only where a node that wears it writes its name: where a branch's has no name, the
// flow is drawn by no branch, and where an outcome's or Other's has none, the nodes that would
// wear it wear the chart's own. Given no
// links, no value, none above zero, or a measure that does not add up (an average, a rate: what
// goes each way makes no whole, so no path is summed and no share written), it says why where it
// would be. A link with no value, or one of zero or below, is not drawn: a line under the plot
// names it by its two nodes, grouped by why, as do the summary and the reader's table. A missing
// value is not zero: a node a link with no value enters or leaves is written as at least its
// value ("≥ 1,300"), and no share is written of it, nor of a whole it is part of; nor of a node
// with more out than in, which would be more than its whole. A name is set apart from the
// numbers beside it, so a name read right to left cannot reorder them. A node the host names
// that no link has (a stage with no rows this period, or a misspelt key) is not drawn, and is
// named as having no paths where the links not drawn are. A link from a node to itself, links
// that run in a loop (by the link that closes it), and two links of one pair are refused.

export type { FlowLink, FlowNode, FlowTone } from "./flow-data";

/** A flow as a host gives it: links of (from, to, value), each value a number, decimal text, or null. */
export type FlowData<V extends ValueIn = ValueIn> = Given<V>;

export type FlowOptions = Header & {
	measure: Measure;
	/** The palette place of the chart's own colour, a whole number from 0 to 5: every node's, but for what one brings. */
	slot?: number;
	/**
	 * The second stage's nodes each in their own palette colour, top to bottom, and every node
	 * after them in the colour of the node most of it came from: a flow told apart by branch.
	 * When any node stands for an outcome that is good or bad, the branches skip the palette's
	 * green, which beside those would read as better. Where some branch's colour has no room for
	 * a name on screen, the flow is drawn by no branch.
	 */
	branches?: boolean;
};

/** The keys flowChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<FlowOptions>({ ...HEADER, measure: true, slot: true, branches: true });

/**
 * Why a flow draws nothing, said where it would be: it was given no links, a measure that does
 * not add up, no value, or none above zero; or it has paths and no room for them.
 */
function whyBare(data: Cleaned, at: { adds: boolean; words: AllWords }): string {
	const { words } = at;
	if (data.given === 0) return words.noRows;
	if (!at.adds) return words.notWhole;
	if (data.missing === data.given) return words.everyMissing;
	return data.paths.length === 0 ? words.noneAbove : words.noRoom;
}

/** Each flow as read and made a graph, while it holds what it held (`once`, by the flow as checked): a resize reads it no more. */
const READ: Kept<Checked<FlowData>, { data: Cleaned; graph: Graph }> = new WeakMap();

/** A flow as read: its nodes' keys checked, its links cleaned, and its graph. */
function readOf(given: FlowData): { data: Cleaned; graph: Graph } {
	// A node listed with no name is named by its key, and twins are found by key alone.
	const nodes = (given.nodes ?? []).map((node) => ({ ...node, label: node.label ?? node.key }));
	refuseTwins(nodes, byKey("nodes", "node"));
	const data = cleaned(given.links);
	return { data, graph: graphOf(data, nodes) };
}

/** A flow of a quantity through stages, drawn as bars joined by ribbons. */
export function flowChart(given: FlowData, options: FlowOptions, env: Env): Scene {
	const checked = checkInput({ what: "flow", data: given }, options, env, {
		known: KEYS,
		needs: ["measure"],
		slot: true,
	});
	const { measure } = options;
	const { data, graph } = once(READ, checked, [], () => readOf(given));
	const percent = percentText(env.locale);
	const rule = { header: options, measure, percent, words: wordsOf(env) };
	// A measure that does not add up (an average, a rate) has no path to draw: what goes one way
	// and what goes another make no whole, so nothing is summed and no share is written.
	const adds = measure.additive !== false;
	const layout = adds ? layoutOf(graph, rule, env) : undefined;
	const at = layout === undefined ? undefined : paintedOf(graph, { layout, rule, options, env });
	// With nothing to draw, or no room, the chart is its header and its words.
	const fits = at !== undefined;
	const shown = fits ? graph.nodes.length - at.layout.folded.length : 0;
	const summary = describeFlow({ cleaned: data, graph }, { measure, percent, shown, adds });
	if (!fits) return bare(env, options, summary, whyBare(data, { adds, ...rule }));
	return drawn(graph, { at, options, summary });
}

/** What a flow laid out is drawn with: its colour, and each node's, every one but its own named on screen. */
function paintedOf(
	graph: Graph,
	given: { layout: FlowLayout; rule: FlowAt["rule"]; options: FlowOptions; env: Env },
): FlowAt {
	const { layout, options } = given;
	const own = seriesPaint(options.slot ?? 0);
	const labelled = { layout, rule: given.rule, whole: graph.whole, env: given.env };
	const ask = {
		own,
		slot: options.slot ?? 0,
		branches: options.branches === true,
		toned: graph.nodes.some((node) => node.tone === "good" || node.tone === "bad"),
		dropped: new Set<Paint>(),
	};
	return { ...labelled, own, paints: namedPaints(layout, ask, namedKeys(labelled)) };
}

/** A flow drawn: its ribbons, bars and labels, the line naming what it does not draw, and what a pointer and a screen reader find. */
function drawn(graph: Graph, given: { at: FlowAt; options: FlowOptions; summary: string }): Scene {
	const { at, options } = given;
	const { layout, rule, env } = at;
	const stops = stopsOf(at);
	const unseen = unseenRows({ graph, ...rule });
	const naming = { graph, words: rule.words, foot: layout.foot, lines: layout.lines, env };
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		summary: given.summary,
		...leftOf(layout.folded.map((node) => ({ key: node.key, label: node.label }))),
		nodes: [
			...headerNodes(env, options),
			...ribbonNodes(at),
			...barNodes(at),
			...labelNodes(at),
			...footNodes(naming),
		],
		hover: {
			snap: "nearest",
			stops,
			columns: columnsOf(
				new Set([
					...stops.flatMap((stop) => stop.items.map((item) => item.key)),
					...unseenKeys(graph),
				]),
				rule,
			),
			...unseenOf(unseen),
		},
	};
}
