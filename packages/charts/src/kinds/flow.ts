import { checkInput, HEADER, keysOf } from "../data/clean";
import { percentText } from "../data/format";
import { type Kept, once } from "../data/remember";
import { refuseTwins } from "../data/rows";
import type { Env, Header, Measure, ValueIn } from "../data/types";
import { type AllWords, wordsOf } from "../data/words";
import { bare, headerNodes } from "../layout/frame";
import { leftOf, unseenOf } from "../marks/more";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { type Cleaned, cleaned, type FlowData as Given } from "./flow-data";
import { type Graph, graphOf } from "./flow-graph";
import { labelNodes } from "./flow-labels";
import { layoutOf } from "./flow-layout";
import { barNodes, type FlowAt, nodePaints, ribbonNodes } from "./flow-marks";
import { footNodes, unseenRows } from "./flow-unseen";
import { columnsOf, describeFlow, stopsOf } from "./flow-words";

// A flow: where a quantity goes, stage by stage. Each node is an upright bar as tall as what
// passes through it, on one scale for every stage; each path is a ribbon as thick as what took
// it, on the same scale, from one node's right edge to the next one's left, in a tint of the
// colour of the node it leaves. Stages are columns, a node's stage its longest path from a
// start. Beside each node, its name, its value and its share of the whole first stage, as many
// of those as fit. When a stage has more nodes than its height has room for, its smallest fold
// into Other, which says how many it holds; with no room for that, or for the ribbons between
// two stages, the chart is its header and its words. Given no links, no value, or none above
// zero, it says why where it would be. A link with no value, or one of zero or below, is not
// drawn: a line under the plot names it by its two nodes and why, as do the summary and the
// reader's table. A missing value is not zero: a node a link with no value enters or leaves is
// written as at least its value ("≥ 1,300"), and no share is written of it, nor of a whole it is
// part of; nor of a node with more out than in, which would be more than its whole. A name is
// set apart from the numbers beside it, so a name read right to left cannot reorder them. A
// node the host names that no link has (a stage with no rows this period, or a misspelt key) is
// not drawn, and is named as having no paths where the links not drawn are. A link from a node
// to itself, or links that run in a loop, are refused, by the link that closes the loop.

export type { FlowLink, FlowNode, FlowTone } from "./flow-data";

/** A flow as a host gives it: links of (from, to, value), each value a number, decimal text, or null. */
export type FlowData<V extends ValueIn = ValueIn> = Given<V>;

export type FlowOptions = Header & {
	measure: Measure;
	/** The palette place of the chart's own colour: every node's, but for what one brings. */
	slot?: number;
	/**
	 * The second stage's nodes each in their own palette colour, top to bottom, and every node
	 * after them in the colour of the node most of it came from: a flow told apart by branch.
	 * When any node stands for an outcome that is good or bad, the branches skip the palette's
	 * green, which beside those would read as better.
	 */
	branches?: boolean;
};

/** The keys flowChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<FlowOptions>({ ...HEADER, measure: true, slot: true, branches: true });

/**
 * Why a flow draws nothing, said where it would be: it was given no links, no value, or none
 * above zero. Nothing to say when it has paths and no room.
 */
function whyBare(data: Cleaned, words: AllWords): string | undefined {
	if (data.given === 0) return words.noRows;
	if (data.missing === data.given) return words.everyMissing;
	return data.paths.length === 0 ? words.noneAbove : undefined;
}

/** Each flow as read and made a graph (`once`): a resize reads it no more. */
const READ: Kept<FlowData, { data: Cleaned; graph: Graph }> = new WeakMap();

/** A flow as read: its nodes' keys checked, its links cleaned, and its graph. */
function readOf(given: FlowData): { data: Cleaned; graph: Graph } {
	refuseTwins(given.nodes ?? [], { list: "nodes", one: "node" });
	const data = cleaned(given.links);
	return { data, graph: graphOf(data, given.nodes) };
}

/** A flow of a quantity through stages, drawn as bars joined by ribbons. */
export function flowChart(given: FlowData, options: FlowOptions, env: Env): Scene {
	checkInput({ what: "flow", data: given }, options, env, { known: KEYS, needs: ["measure"] });
	const { measure } = options;
	const { data, graph } = once(READ, given, [], () => readOf(given));
	const percent = percentText(env.locale);
	const rule = { header: options, measure, percent, words: wordsOf(env) };
	const layout = layoutOf(graph, rule, env);
	// With nothing to draw, or no room, the chart is its header and its words.
	const shown = layout === undefined ? 0 : graph.nodes.length - layout.folded.length;
	const summary = describeFlow({ cleaned: data, graph }, { measure, percent, shown });
	if (layout === undefined) return bare(env, options, summary, whyBare(data, rule.words));
	const own = seriesPaint(options.slot ?? 0);
	const paints = nodePaints(layout, {
		own,
		slot: options.slot ?? 0,
		branches: options.branches === true,
		toned: graph.nodes.some((node) => node.tone === "good" || node.tone === "bad"),
	});
	const at: FlowAt = { layout, rule, whole: graph.whole, own, paints, env };
	return drawn(graph, { at, options, summary });
}

/** A flow drawn: its ribbons, bars and labels, the line naming what it does not draw, and what a pointer and a screen reader find. */
function drawn(graph: Graph, given: { at: FlowAt; options: FlowOptions; summary: string }): Scene {
	const { at, options } = given;
	const { layout, rule, env } = at;
	const stops = stopsOf(at);
	const unseen = unseenRows({ graph, ...rule });
	const naming = { graph, words: rule.words, foot: layout.foot, env };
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
			columns: columnsOf([...stops, ...unseen], rule),
			...unseenOf(unseen),
		},
	};
}
