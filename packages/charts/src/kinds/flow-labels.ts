import type { Box, SceneNode, TextNode } from "../scene/types";
import { isolated } from "../text/bidi";
import { fitOrNone } from "../text/measure";
import { LINE, MUTED, SPACE, TEXT } from "../theme";
import { labelWidth, NODE, type Pieces, piecesOf } from "./flow-layout";
import type { FlowAt } from "./flow-marks";
import type { Placed } from "./flow-place";

// The words beside a flow's nodes: each node's name, its value and its share of the whole first
// stage, in one line of text at the node's right, in its middle, before the next stage's nodes
// (or the picture's edge, for the last stage). The pieces are written for every node of a
// stage or for none of it: where one node's label has no room, the shares of the stage go
// first; then each name is cut to the room its value leaves, as the value is what the chart is
// read for; only where even a cut name and its value do not fit do the values go, each name cut
// to its room, or left out. Other's name is never cut, as it says how many it holds: it is
// written whole, or its label is not written. Two nodes of a stage
// are a label's height apart at least, so two labels never meet. A name is set apart from the
// numbers after it (`isolated`), so a name read right to left cannot reorder them. A share is
// quieter than its value, in grey. Every label is set on a thin ring of the surface (`halo`):
// between two stages a label sits over the ribbons, whose tints add up where they cross, and
// no ink reads on every ground they make; on the ring, ink and grey read as on the surface.

/** How much of a label a stage writes: the whole of it, its name (cut where it must be) and value, or its name alone. */
type Level = 0 | 1 | 2;

/** What a flow's labels are written from: its layout, its rule, its whole and its room, whatever its nodes wear. */
type LabelAt = Pick<FlowAt, "layout" | "rule" | "whole" | "env">;

/**
 * A node's name in a room: whole where it fits (a name the host left empty fits any room), else
 * cut, if a cut one fits; none where not even that. Other's is whole or none: cut, it would lose
 * the count it says.
 */
function nameIn(pieces: Pieces, room: number, at: LabelAt): string | undefined {
	const { env } = at;
	const least = pieces.uncut === true ? Number.POSITIVE_INFINITY : env.measure("Abc…", TEXT.name);
	return fitOrNone(pieces.name, { width: room, least, font: TEXT.name, measure: env.measure });
}

/** The room a label's name has beside the numbers it writes. */
const nameRoom = (pieces: Pieces, room: number, at: LabelAt) =>
	room - labelWidth({ ...pieces, name: "" }, at.env);

/** The room a node's label has, from past its bar to before the next stage's nodes. */
function roomOf(node: Placed, at: LabelAt): { x: number; room: number } {
	const x = node.x + NODE + SPACE.value;
	const end = at.layout.ends[node.stage] ?? at.env.width;
	return { x, room: end - x - (end >= at.env.width ? 0 : SPACE.value) };
}

/** The most of a label that fits its room: whole, else its value and its name cut to the room left, else its name. */
function levelOf(pieces: Pieces, room: number, at: LabelAt): Level {
	if (labelWidth(pieces, at.env) <= room) return 2;
	const valued = { ...pieces, share: undefined };
	return nameIn(pieces, nameRoom(valued, room, at), at) === undefined ? 0 : 1;
}

/** A node's label as drawn, and how wide it is. */
type Label = { key: string; node: TextNode; width: number };

/** A node's label at a level: one line, its name set apart, its value in a value's weight and its share quieter. */
function labelOf(node: Placed, at: LabelAt & { level: Level }): Label | undefined {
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
		halo: true,
		...TEXT.name,
	};
	if (at.level === 0) {
		const name = nameIn(pieces, room, at);
		// An empty name alone writes nothing, and a label that writes nothing is none.
		if (name === undefined || name === "") return undefined;
		const full = name === pieces.name ? {} : { full: pieces.name };
		return {
			key: node.key,
			node: { ...set, text: name, ...full },
			width: env.measure(name, TEXT.name),
		};
	}
	const share = at.level === 2 ? pieces.share : undefined;
	const kept = { ...pieces, share };
	const name = nameIn(pieces, nameRoom(kept, room, at), at) ?? pieces.name;
	const runs = [
		{ text: isolated(name) },
		{ text: pieces.value, weight: TEXT.value.weight },
		...(share === undefined ? [] : [{ text: share, fill: MUTED }]),
	];
	const text = runs.map((run) => run.text).join("");
	// A cut name keeps the whole label to read, as every cut text does.
	const full = name === pieces.name ? {} : { full: `${isolated(pieces.name)}${pieces.value}` };
	return {
		key: node.key,
		node: { ...set, text, runs, ...full },
		width: labelWidth({ ...kept, name }, env),
	};
}

/** Each stage's level: what its tightest label allows. */
function stageLevels(at: LabelAt): Map<number, Level> {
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
function labelsOf(at: LabelAt): Label[] {
	const levels = stageLevels(at);
	return at.layout.nodes.flatMap(
		(node) => labelOf(node, { ...at, level: levels.get(node.stage) ?? 0 }) ?? [],
	);
}

/** Every node's label, as drawn. */
export const labelNodes = (at: FlowAt): SceneNode[] => labelsOf(at).map((label) => label.node);

/**
 * The keys of the nodes whose labels are written: those that name the colour they wear on
 * screen (`namedPaints`). A label is set in ink whatever its node wears, so these are found
 * before the colours are.
 */
export const namedKeys = (at: LabelAt): Set<string> =>
	new Set(labelsOf(at).map((label) => label.key));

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
