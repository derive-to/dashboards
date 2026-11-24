import { finiteOrNone } from "../data/clean";
import { type Percent, topAsWritten } from "../data/format";
import type { Measure } from "../data/types";
import { counted, noValue, shownOf, summary } from "../describe";
import type { HoverItem, HoverStop } from "../scene/types";
import { LINE } from "../theme";
import type { Cleaned } from "./flow-data";
import type { Graph, GraphNode } from "./flow-graph";
import { labelEnds } from "./flow-labels";
import { NODE } from "./flow-layout";
import { colorOf, type FlowAt, ribbonOutline } from "./flow-marks";
import type { Placed, Ribbon } from "./flow-place";

// What a flow says: the summary for a reader who cannot see it, and what a pointer finds on a
// node or a ribbon. The summary speaks of the whole flow from the same numbers as the picture,
// whatever had room: where it starts, where it ends, its largest path, and what was not drawn.

/** A share of a whole, written; none when it is not a number a percent can say. */
const shareText = (part: number, whole: number, percent: Percent) => {
	const share = whole > 0 ? finiteOrNone(part / whole) : null;
	return share === null ? undefined : percent(share);
};

/**
 * A node's share of what flowed into the nodes it came from, under one label in every stop (a
 * column of a table), with the name of the node it came from beside it when it is one.
 */
function parentItem(node: Placed, at: FlowAt & { into: readonly Ribbon[] }): HoverItem[] {
	const { percent } = at.rule;
	const words = at.rule.words.flow;
	const parents = [...new Map(at.into.map((ribbon) => [ribbon.from.key, ribbon.from])).values()];
	const [only] = parents;
	const whole = parents.reduce((sum, parent) => sum + parent.size, 0);
	const value = shareText(node.into, whole, percent);
	if (only === undefined || value === undefined) return [];
	const aside = parents.length === 1 ? { aside: only.label } : {};
	const item = { key: "source", label: words.ofSource, value, ...aside };
	return [{ ...item, color: colorOf(node, at), ...middleOf(node) }];
}

/** The middle of a node's bar. */
const middleOf = (node: Placed) => ({ x: node.x + NODE / 2, y: node.y + node.height / 2 });

/**
 * What a node lights, and where a pointer finds it: its bar and its label beside it, as tall as
 * the bar or a line of the label, whichever is taller. Two nodes of a stage are a pair of lines
 * apart at least, so no two bands meet.
 */
function bandOf(node: Placed, end: number) {
	const top = Math.min(node.y, node.y + node.height / 2 - LINE.pair / 2);
	const bottom = Math.max(node.y + node.height, node.y + node.height / 2 + LINE.pair / 2);
	return { x: node.x, y: top, width: Math.max(NODE, end - node.x), height: bottom - top };
}

/** What a pointer finds on a node: its value, its share of the first stage, and of where it came from. */
function nodeStop(
	node: Placed,
	at: FlowAt & { into: readonly Ribbon[]; ends: ReadonlyMap<string, number> },
): HoverStop {
	const { measure, percent } = at.rule;
	const words = at.rule.words.flow;
	const color = colorOf(node, at);
	const middle = middleOf(node);
	const share = shareText(node.value, at.total, percent);
	return {
		key: node.key,
		...middle,
		title: node.label,
		band: bandOf(node, at.ends.get(node.key) ?? node.x + NODE),
		items: [
			{ key: "value", label: measure.label, value: measure.text(node.value), color, ...middle },
			...(share === undefined
				? []
				: [{ key: "share", label: words.ofAll, value: share, color, ...middle }]),
			...parentItem(node, at),
		],
	};
}

/** What a pointer finds on a ribbon: how much went that way, and its share of the node it left. */
function ribbonStop(ribbon: Ribbon, at: FlowAt): HoverStop {
	const { measure, percent } = at.rule;
	const words = at.rule.words.flow;
	const { from, to, path } = ribbon;
	const x = (from.x + NODE + to.x) / 2;
	const y = (ribbon.y0 + ribbon.y1 + ribbon.thick) / 2;
	const color = colorOf(from, at);
	const share = shareText(path.size, from.out, percent);
	return {
		key: path.key,
		x,
		y,
		title: words.link(from.label, to.label),
		outline: ribbonOutline(ribbon),
		items: [
			{ key: "value", label: measure.label, value: measure.text(path.value), color, x, y },
			...(share === undefined
				? []
				: [
						{
							key: "source",
							label: words.ofSource,
							value: share,
							aside: from.label,
							color,
							x,
							y,
						},
					]),
		],
	};
}

/** Every stop: each node, stage by stage, then each ribbon, found inside its outline. */
export function stopsOf(at: FlowAt): HoverStop[] {
	const into = Map.groupBy(at.layout.ribbons, (ribbon) => ribbon.to.key);
	const ends = labelEnds(at);
	return [
		...at.layout.nodes.map((node) =>
			nodeStop(node, { ...at, ends, into: into.get(node.key) ?? [] }),
		),
		...at.layout.ribbons.map((ribbon) => ribbonStop(ribbon, at)),
	];
}

/** What a flow's words are written with: its measure, and its percent writer. */
export type Wording = { measure: Measure; percent: Percent };

/** The most nodes a sentence names one by one; the rest are counted. */
const NAMED = 4;

/**
 * Some nodes, largest first, each with its value and its share of all: "Left, 2,700, 68%". One
 * node alone that is all of the first stage has no share worth saying.
 */
function listed(nodes: readonly GraphNode[], at: Wording & { total: number }): string {
	const ranked = nodes.toSorted((a, b) => b.value - a.value || a.listed - b.listed);
	const alone = nodes.length === 1 && nodes[0]?.stage === 0;
	const said = ranked.slice(0, NAMED).map((node) => {
		const share = alone ? undefined : shareText(node.value, at.total, at.percent);
		return [node.label, at.measure.text(node.value), share]
			.filter((p) => p !== undefined)
			.join(", ");
	});
	const more = ranked.length > NAMED ? [counted(ranked.length - NAMED, "more", "more")] : [];
	return [...said, ...more].join("; ");
}

/** The largest path, as its value is written: none of one path alone, or when the two largest read alike. */
function largestOf(graph: Graph, at: Wording): string | undefined {
	const top = topAsWritten(graph.paths, (path) => path.value, at.measure.text);
	if (top === undefined) return undefined;
	const name = (key: string) => graph.nodes.find((node) => node.key === key)?.label ?? key;
	const share = shareText(top.value, graph.total, at.percent);
	const of = share === undefined ? "" : `, ${share} of all`;
	return `Largest path: ${name(top.from)} to ${name(top.to)}, ${at.measure.text(top.value)}${of}`;
}

/**
 * The flow in words: how many stages, nodes (and how many had room of their own) and paths it
 * was given; where it starts and where it ends, each with its share of the whole first stage;
 * its largest path; and how many links had no value, or one of zero, and so were not drawn.
 */
export function describeFlow(
	data: { cleaned: Cleaned; graph: Graph },
	at: Wording & { shown: number },
): string {
	const { cleaned, graph } = data;
	const told = { ...at, total: graph.total };
	const starts = graph.nodes.filter((node) => node.stage === 0);
	const ends = graph.nodes.filter((node) => node.out === 0);
	return summary(
		[
			`Flow of ${at.measure.label}`,
			graph.stages > 0 ? counted(graph.stages, "stage") : undefined,
			graph.nodes.length > 0 ? shownOf(graph.nodes.length, at.shown, "node") : undefined,
			counted(cleaned.given, "path"),
		],
		[
			starts.length > 0 ? `Starts: ${listed(starts, told)}` : undefined,
			ends.length > 0 ? `Ends: ${listed(ends, told)}` : undefined,
			largestOf(graph, at),
			noValue(cleaned.missing, "path"),
			cleaned.zero > 0 ? `Zero: ${counted(cleaned.zero, "path")}` : undefined,
		],
	);
}
