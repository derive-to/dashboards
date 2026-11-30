import type { Env } from "../data/types";
import { NAME_MOST } from "../marks/legend";
import type { TextRun } from "../scene/types";
import { type Font, fitted } from "../text/measure";
import { INK, LINE, MUTED, TEXT } from "../theme";
import type { Slice } from "./parts-data";

// How a part's label beside the bar is written: two short lines, its name in plain ink, and
// under it its share as the weighty number with its value after it, muted ("46% · 1,240"). Two
// lines keep a label about as narrow as its name, so most labels sit over their own segment. A
// label reads the same way down on either side of the bar, so the line next to the bar is its
// numbers' over the bar and its name's under it. A label is written whole, or short (its name
// and share), and its name is cut at a legend name's most.

/** How much of a label is written: name, share and value, or name and share. */
export type Form = "full" | "short";

/** The numbers' fonts: the share's (a value's), and the value's after it (a tick's weight, at the same size). */
const SHARE: Font = TEXT.value;
const VALUE: Font = { size: TEXT.value.size, weight: TEXT.tick.weight };

/** From one line of a label to the next: two lines set close, so they read as one label. */
export const PAIR = LINE.pair;
/** How tall a label is, its air included, and how far its text reaches above and below its middle. */
export const LABEL_HEIGHT = 2 * PAIR;
export const LABEL_REACH = PAIR / 2 + TEXT.name.size / 2;

/** A label: its name (cut, with the whole when it was), its numbers' runs, and how wide the wider line is. */
export type Label = {
	name: { text: string; full?: string };
	numbers: readonly TextRun[];
	width: number;
	/** How wide each of its two lines is: its leader leaves the one next to the bar. */
	lines: { name: number; numbers: number };
};

/** A part's label in a form. */
export function labelOf(slice: Slice, form: Form, env: Env): Label {
	const name = fitted(slice.label, NAME_MOST, TEXT.name, env.measure);
	const value = form === "full" ? ` · ${slice.text}` : "";
	const numbers: TextRun[] = [
		{ text: slice.percent, fill: INK },
		...(value === "" ? [] : [{ text: value, fill: MUTED, weight: VALUE.weight ?? 0 }]),
	];
	const wide = env.measure(slice.percent, SHARE) + (value === "" ? 0 : env.measure(value, VALUE));
	const named = env.measure(name.text, TEXT.name);
	return { name, numbers, width: Math.max(named, wide), lines: { name: named, numbers: wide } };
}
