import type { Measure, Scene, SceneNode } from "../src/index";
import { flat } from "./scene";

// The numbers written on a value axis, read off a scene, and held to the scale its marks are
// drawn on: each written number must sit where that scale puts the value it names. Marks that
// agree with one another but not with their own axis (bars at half height under the same
// numbers) pass every law that fits its scale from the marks alone; they fail here.

/** A number written on a value axis: where it sits along the scale, read as the marks' places are, and its words. */
export type Tick = { at: number; text: string };

/**
 * A value axis as a law holds marks to it: the numbers written on it, and the measure they are
 * written in. An axis writes its numbers short (the measure's tick writer), or whole where the
 * short ones would repeat (its text writer): a number may read as either.
 */
export type Axis = { ticks: readonly Tick[]; reads: Pick<Measure, "text" | "tick"> };

/** The scale fitted from the marks: the places of the two anchors it was fitted through, and the value at a place. */
export type Fitted = { from: number; to: number; value: (at: number) => number };

/** Whether a tick's words are a number ("$1.2K", "−4.5%", "5K%", "2026", "5E−7"), not a name ("Mar", "Q3"). */
export const numeric = (text: string) =>
	/\d/u.test(text) &&
	!/\p{L}/u.test(text.replace(/[KMBT](?=%?$)/u, "").replace(/(?<=\d)E(?=[−-]?\d)/u, ""));

/** Every text of some marks, a group's children too. */
const textsIn = (nodes: readonly SceneNode[]) =>
	flat(nodes).flatMap((node) => (node.kind === "text" && node.part === "tick" ? [node] : []));

/**
 * The numbers written up a value axis beside a plot (each set to end at the axis, centred on its
 * height), as heights above `base`: where they sit as a plot over time reads its marks, up from
 * its zero line or its top. Pass a scene, or one panel's marks.
 */
export const ticksUp = (from: Scene | readonly SceneNode[], base: number): Tick[] =>
	textsIn("nodes" in from ? from.nodes : from).flatMap((node) =>
		node.anchor === "end" && node.baseline === "middle"
			? [{ at: base - node.y, text: node.text }]
			: [],
	);

/**
 * The value axis up the side of a plot as `offScale` takes it (`{ axis }`, to spread into its
 * rule): its numbers as heights above `base`, written in `reads`. Nothing when there is no base
 * to read heights from, or no measure to read the numbers by.
 */
export const axisUp = (
	scene: Scene,
	base: number | undefined,
	reads: Axis["reads"] | undefined,
): { axis?: Axis } =>
	base === undefined || reads === undefined ? {} : { axis: { ticks: ticksUp(scene, base), reads } };

/**
 * The numbers written along a value axis under a plot (each centred on its place, hanging
 * under the plot), as places right of `base`: for a chart whose axis under its plot is a value
 * axis (rows, a scatter's across), never a time axis, whose years read as numbers.
 */
export const ticksAlong = (from: Scene | readonly SceneNode[], base: number): Tick[] =>
	textsIn("nodes" in from ? from.nodes : from).flatMap((node) =>
		node.anchor === "middle" && node.baseline === "hanging" && numeric(node.text)
			? [{ at: node.x - base, text: node.text }]
			: [],
	);

/** What a letter after a short number multiplies it by: "1.2K" is 1,200. */
const SHORT: Readonly<Record<string, number>> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };

/**
 * The amount a number's words say, in the units they are written in ("−$1.2K" is −1,200, "45%"
 * is 45, "5E−7" is five ten-millionths): enough to tell which of two numbers written by one
 * writer is the larger. Its sign is the one before its figures, not its power of ten's. Not a
 * number for words that hold none.
 */
function amountOf(text: string): number {
	const found = /(\d[\d,]*(?:\.\d+)?|\.\d+)(?:E([−-]?\d+))?\s*([KMBT])?/u.exec(text);
	if (found === null) return Number.NaN;
	const digits = Number((found[1] ?? "").replaceAll(",", ""));
	const power = Number((found[2] ?? "0").replace("−", "-"));
	const sign = /[−-]/u.test(text.slice(0, found.index)) ? -1 : 1;
	return sign * digits * 10 ** power * (SHORT[found[3] ?? ""] ?? 1);
}

/** Whether some value between two writes as a text: the text's amount lies between theirs, as one writer writes them. */
function between(text: string, ends: readonly [number, number], write: (value: number) => string) {
	const [a, b] = ends.map((value) => amountOf(write(value)));
	const t = amountOf(text);
	return a !== undefined && b !== undefined && t >= Math.min(a, b) && t <= Math.max(a, b);
}

/**
 * Every number written on an axis that does not sit where the scale fitted from the marks puts
 * the value it names. Nothing is said when the marks fit no scale (every value one, all at one
 * place, or the two it is fitted through nearer than their own slack). How far a tick may be off: the scale is fitted through two marks, each up to `slack`
 * off, so a place further from them may be off by more, in proportion (`slack` times one, plus
 * twice its distance from the further anchor over the distance between them). Within that room
 * some value must write as the tick's words: the words' amount lies between the amounts written
 * for the values at the room's two ends, by the axis's short writer or its whole one. So a writer
 * that rounds (2,250 as "2.3K") is read right a float either side of where it rounds.
 */
export function axisOff(
	scale: Fitted | undefined,
	axis: Axis | undefined,
	slack: number,
): string[] {
	if (scale === undefined || axis === undefined) return [];
	const apart = Math.abs(scale.to - scale.from);
	// Two marks no further apart than each may be off pin no scale: nothing can be read by it.
	if (apart <= 2 * slack) return [];
	const { reads } = axis;
	return axis.ticks.flatMap((tick) => {
		const far = Math.max(Math.abs(tick.at - scale.from), Math.abs(tick.at - scale.to));
		const room = slack * (1 + (2 * far) / apart);
		const ends = [scale.value(tick.at - room), scale.value(tick.at + room)] as const;
		const read = between(tick.text, ends, reads.tick) || between(tick.text, ends, reads.text);
		return read
			? []
			: [`the tick "${tick.text}" sits where the marks put ${reads.text(scale.value(tick.at))}`];
	});
}
