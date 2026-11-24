import type { SceneNode } from "../scene/types";
import { fitOrNone } from "../text/measure";
import { MUTED, SPACE, TEXT } from "../theme";
import { labelWidth, NODE, type Pieces, piecesOf } from "./flow-layout";
import type { FlowAt } from "./flow-marks";
import type { Placed } from "./flow-place";

// The words beside a flow's nodes: each node's name, its value and its share of the whole first
// stage, in one line of text at the node's right, in its middle, before the next stage's nodes
// (or the picture's edge, for the last stage). The pieces are written for every node of a
// stage or for none of it: where one node's label has no room, the shares of the stage go
// first, then the values; then each name is cut to its room, or left out. Two nodes of a stage
// are a label's height apart at least, so two labels never meet.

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

/** A node's label at a level: one line, its value in a value's weight and its share in grey. */
function labelOf(node: Placed, at: FlowAt & { level: Level }): SceneNode[] {
	const { env } = at;
	const { x, room } = roomOf(node, at);
	const pieces = piecesOf(node, { rule: at.rule, total: at.total });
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
		if (name === undefined || name === "") return [];
		return [{ ...set, text: name, ...(name === pieces.name ? {} : { full: pieces.name }) }];
	}
	const share = at.level === 2 ? pieces.share : undefined;
	const runs = [
		{ text: pieces.name },
		{ text: pieces.value, weight: TEXT.value.weight },
		...(share === undefined ? [] : [{ text: share, fill: MUTED }]),
	];
	return [{ ...set, text: runs.map((run) => run.text).join(""), runs }];
}

/** Each stage's level: what its tightest label allows. */
function stageLevels(at: FlowAt): Map<number, Level> {
	const stages = Map.groupBy(at.layout.nodes, (node) => node.stage);
	return new Map(
		[...stages.entries()].map(([s, stage]) => {
			const levels = stage.map((node) =>
				levelOf(piecesOf(node, { rule: at.rule, total: at.total }), roomOf(node, at).room, at),
			);
			return [s, levels.reduce<Level>((least, one) => (one < least ? one : least), 2)];
		}),
	);
}

/** Every node's label, each stage written to the level its tightest label allows. */
export function labelNodes(at: FlowAt): SceneNode[] {
	const levels = stageLevels(at);
	return at.layout.nodes.flatMap((node) =>
		labelOf(node, { ...at, level: levels.get(node.stage) ?? 0 }),
	);
}

/**
 * Where each node's label ends across, by key: its name, value and share as its stage writes
 * them, no further than its room. A name cut to its room ends at the room's end.
 */
export function labelEnds(at: FlowAt): Map<string, number> {
	const levels = stageLevels(at);
	return new Map(
		at.layout.nodes.map((node) => {
			const { x, room } = roomOf(node, at);
			const pieces = piecesOf(node, { rule: at.rule, total: at.total });
			const level = levels.get(node.stage) ?? 0;
			const width =
				level === 0
					? at.env.measure(pieces.name, TEXT.name)
					: labelWidth(level === 2 ? pieces : { ...pieces, share: undefined }, at.env);
			return [node.key, x + Math.max(0, Math.min(room, width))];
		}),
	);
}
