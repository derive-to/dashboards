import type { Box, SceneNode, TextNode } from "../scene/types";
import { isolated } from "../text/bidi";
import { fitOrNone } from "../text/measure";
import { INK, LINE, MUTED, SPACE, TEXT } from "../theme";
import { labelWidth, NODE, type Pieces, piecesOf } from "./flow-layout";
import type { FlowAt } from "./flow-marks";
import type { Placed } from "./flow-place";

// The words beside a flow's nodes: each node's name, its value and its share of the whole first
// stage, in one line of text at the node's right, in its middle, before the next stage's nodes
// (or the picture's edge, for the last stage). The pieces are written for every node of a
// stage or for none of it: where one node's label has no room, the shares of the stage go
// first, then the values; then each name is cut to its room, or left out. Two nodes of a stage
// are a label's height apart at least, so two labels never meet. A name is set apart from the
// numbers after it (`isolated`), so a name read right to left cannot reorder them. A share is
// quieter than its value: grey past the last stage, on the surface; between two stages, where
// the label sits over the ribbons, in ink, as grey there would not read, and lighter than the
// value.

/** How much of a label a stage writes: the whole of it, its name and value, or its name alone. */
type Level = 0 | 1 | 2;

/** The room a node's label has, from past its bar to before the next stage's nodes. */
function roomOf(node: Placed, at: FlowAt): { x: number; room: number } {
	const x = node.x + NODE + SPACE.value;
	const end = at.layout.ends[node.stage] ?? at.env.width;
	return { x, room: end - x - (end >= at.env.width ? 0 : SPACE.value) };
}

/** The most of a label that fits its room whole. */
function levelOf(pieces: Pieces, room: number, at: FlowAt): Level {
	if (labelWidth(pieces, at.env) <= room) return 2;
	return labelWidth({ ...pieces, share: undefined }, at.env) <= room ? 1 : 0;
}

/** A node's label as drawn, and how wide it is. */
type Label = { key: string; node: TextNode; width: number };

/** Whether a node's label sits over the ribbons to the next stage: every stage's but the last's. */
const overRibbons = (node: Placed, at: FlowAt) => node.stage < at.layout.ends.length - 1;

/** A node's label at a level: one line, its name set apart, its value in a value's weight and its share quieter. */
function labelOf(node: Placed, at: FlowAt & { level: Level }): Label | undefined {
	const { env } = at;
	const { x, room } = roomOf(node, at);
	const pieces = piecesOf(node, { rule: at.rule, whole: at.whole });
	const set = {
		kind: "text" as const,
		part: "name" as const,
		key: node.key,
		x,
		y: node.y + node.height / 2,
		baseline: "middle" as const,
		...TEXT.name,
	};
	if (at.level === 0) {
		const least = env.measure("Abc…", TEXT.name);
		const name = fitOrNone(pieces.name, {
			width: room,
			least,
			font: TEXT.name,
			measure: env.measure,
		});
		if (name === undefined || name === "") return undefined;
		const full = name === pieces.name ? {} : { full: pieces.name };
		return {
			key: node.key,
			node: { ...set, text: name, ...full },
			width: env.measure(name, TEXT.name),
		};
	}
	const share = at.level === 2 ? pieces.share : undefined;
	const runs = [
		{ text: isolated(pieces.name) },
		{ text: pieces.value, weight: TEXT.value.weight },
		...(share === undefined ? [] : [{ text: share, fill: overRibbons(node, at) ? INK : MUTED }]),
	];
	const text = runs.map((run) => run.text).join("");
	return {
		key: node.key,
		node: { ...set, text, runs },
		width: labelWidth({ ...pieces, share }, env),
	};
}

/** Each stage's level: what its tightest label allows. */
function stageLevels(at: FlowAt): Map<number, Level> {
	const stages = Map.groupBy(at.layout.nodes, (node) => node.stage);
	return new Map(
		[...stages.entries()].map(([s, stage]) => {
			const levels = stage.map((node) =>
				levelOf(piecesOf(node, { rule: at.rule, whole: at.whole }), roomOf(node, at).room, at),
			);
			return [s, levels.reduce<Level>((least, one) => (one < least ? one : least), 2)];
		}),
	);
}

/** Every node's label, each stage written to the level its tightest label allows. */
function labelsOf(at: FlowAt): Label[] {
	const levels = stageLevels(at);
	return at.layout.nodes.flatMap(
		(node) => labelOf(node, { ...at, level: levels.get(node.stage) ?? 0 }) ?? [],
	);
}

/** Every node's label, as drawn. */
export const labelNodes = (at: FlowAt): SceneNode[] => labelsOf(at).map((label) => label.node);

/**
 * The box of each node's label, by key: as wide as its text and a line of it tall (its size and
 * the room a line keeps over and under it, as a browser finds a text), set as it is drawn. A
 * node whose label has no room has none.
 */
export function labelBoxes(at: FlowAt): Map<string, Box> {
	return new Map(
		labelsOf(at).map(({ key, node, width }) => [
			key,
			{ x: node.x, y: node.y - LINE.pair / 2, width, height: LINE.pair },
		]),
	);
}
