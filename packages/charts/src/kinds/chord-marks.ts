import type { Env } from "../data/types";
import type { Paint, SceneNode } from "../scene/types";
import type { ChordLayout, ChordRule } from "./chord-layout";
import { nameNodes, pieceNodes, ribbonNodes, colorOf as ringColor } from "./ring-marks";

// A chord's marks: a ribbon for each link, largest first so a small one lies on top, each solid
// in the colour of the thing that sent it; then the ring's pieces over the ribbons' ends; then the
// names beside the ring. On a chord colour is what says who sent a ribbon, so a ribbon is one
// colour from end to end, never a blend of its two.

/** What a chord's marks are drawn with. */
export type ChordAt = {
	layout: ChordLayout;
	rule: ChordRule;
	/** Each thing's colour, by key. */
	paints: ReadonlyMap<string, Paint>;
	env: Env;
};

/** A thing's colour: the one worked out for it, else the quiet grey. */
export const colorOf = (thing: { key: string }, at: Pick<ChordAt, "paints">): Paint =>
	ringColor(thing, at);

/** The chord drawn: its ribbons, each in its sender's colour, its pieces over them, and its names. */
export const chordNodes = (at: ChordAt): SceneNode[] => [
	...ribbonNodes(at.layout.ribbons, (ribbon) => colorOf(ribbon.from.thing, at)),
	...pieceNodes(at.layout.pieces, at),
	...nameNodes(at.layout.names),
];
