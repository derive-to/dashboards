import type { Env } from "../data/types";
import { pointOn, type RingEnd } from "../marks/ring";
import type { Fill, Paint, SceneNode } from "../scene/types";
import { fitted } from "../text/measure";
import { OTHER, TEXT } from "../theme";
import type { Head, LoomLayout, LoomRule } from "./loom-layout";
import type { Ribbon } from "./ring-graph";
import { nameNodes, pieceNodes, ribbonNodes, colorOf as ringColor } from "./ring-marks";

// A loom's marks: a ribbon for each link, largest first so a small one lies on top; then the
// halves' pieces over the ribbons' ends; then the names beside them and the words over each half.
// The sides already say which way a ribbon runs, so its colour is free to say both its ends: a
// ribbon between two things that each wear a colour of their own runs from its sender's colour
// to its receiver's. A ribbon with a grey end, or between two ends of one colour (what stayed),
// is its sender's colour alone.

/** What a loom's marks are drawn with. */
export type LoomAt = {
	layout: LoomLayout;
	rule: LoomRule;
	/** Each thing's colour, by key: the same on both sides. */
	paints: ReadonlyMap<string, Paint>;
	env: Env;
};

/** A thing's colour: the one worked out for it, else the quiet grey. */
export const colorOf = (thing: { key: string }, at: Pick<LoomAt, "paints">): Paint =>
	ringColor(thing, at);

/** The middle of a ribbon's end, where its blend starts or stops. */
const middleOf = (end: RingEnd) => pointOn(end, end.radius, (end.from + end.to) / 2);

/** A ribbon's fill: from its sender's colour to its receiver's where both wear their own and they differ, else its sender's. */
export function fillOf(ribbon: Ribbon, at: Pick<LoomAt, "paints">): Fill {
	const from = colorOf(ribbon.from.thing, at);
	const to = colorOf(ribbon.to.thing, at);
	if (from === OTHER || to === OTHER || from === to) return from;
	return { blend: [from, to], from: middleOf(ribbon.source), to: middleOf(ribbon.target) };
}

/** A word over a half, cut to the room between it and the edge of the picture on its side. */
function headNode(head: Head, env: Env): SceneNode {
	const room = head.anchor === "end" ? head.x : env.width - head.x;
	return {
		kind: "text",
		part: "column",
		x: head.x,
		y: head.y,
		anchor: head.anchor,
		baseline: "middle",
		...fitted(head.text, room, TEXT.tick, env.measure),
		...TEXT.tick,
	};
}

/** The loom drawn: its ribbons, its pieces over them, its names, and the words over its halves. */
export function loomNodes(at: LoomAt): SceneNode[] {
	const { layout } = at;
	return [
		...ribbonNodes(layout.ribbons, (ribbon) => fillOf(ribbon, at)),
		...pieceNodes([...layout.left, ...layout.right], at),
		...nameNodes(layout.names),
		...layout.heads.map((head) => headNode(head, at.env)),
	];
}
