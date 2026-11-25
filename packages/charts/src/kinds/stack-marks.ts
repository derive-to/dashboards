import { keyOf, pairKey } from "../data/rows";
import type { Env, Measure, Reads } from "../data/types";
import type { AllWords } from "../data/words";
import type { LegendItem } from "../marks/legend";
import type { Corners, Paint, SceneNode } from "../scene/types";
import { MARK, OTHER, paintAt, paintsOf, roundedEnd } from "../theme";
import { rowName, rowValue } from "./row-chart";
import type { StackArrange } from "./stack-data";
import type { StackLayout } from "./stack-layout";
import { barEnd, type Placed, placesOf } from "./stack-places";
import type { Bar, Column, Split } from "./stack-split";

// A stack's rows: each row's name, its segments in their parts' colours parted by a gap of the
// surface (or its parts' thin bars side by side), and its total past the bar's end. What stands
// around the rows (the zero line or the axis, the line naming what has no mark) is
// `stack-chrome.ts`. A
// part's colour is on its segments and its swatch only: text is never in a series colour. No
// number is written on a segment: the house sets text on a fill only where the fill stops short
// of its full colour (a heat cell), and a segment wears its part's colour at full strength.

/** What a stack's marks are drawn with. */
export type StackAt = {
	layout: StackLayout;
	arrange: StackArrange;
	/** Each part's colour, by its column. */
	paints: ReadonlyMap<Column, Paint>;
	measure: Measure;
	/** How a share reads along the axis of a stack of shares. */
	shares: Reads;
	words: AllWords;
	env: Env;
};

/** Each part's colour by the palette rule, in the order drawn, and the legend's entries that name them. */
export function paintedOf(split: Split): { paints: Map<Column, Paint>; items: LegendItem[] } {
	const tones = paintsOf(split.columns.map((c) => c.tint));
	const paints = new Map(split.columns.map((column, i) => [column, paintAt(tones, i)]));
	const items = split.columns.map((c, i) => ({
		key: c.key,
		label: c.label,
		color: paintAt(tones, i),
	}));
	return { paints, items };
}

/** A part's colour: the one the palette rule gave it, Other's grey when it has none. */
export const colorOf = (column: Column, at: Pick<StackAt, "paints">): Paint =>
	at.paints.get(column) ?? OTHER;

/** A segment's mark: what part of what row it is. */
const segmentKey = (column: Column, bar: Bar) => pairKey(column.key, keyOf(bar));

/**
 * A segment's corners: only a bar's outer ends are rounded, the cuts between segments square. A
 * stack stands on the zero line, so only its far end is; a share is a whole, rounded at both.
 */
function cornersOf(place: Placed, arrange: StackArrange): Corners | number {
	if (arrange === "grouped") return roundedEnd((place.cell.value ?? 0) >= 0 ? "right" : "left");
	if (arrange === "share" && place.first && place.last) return MARK.round;
	if (arrange === "share" && place.first) return roundedEnd("left");
	return place.last ? roundedEnd("right") : 0;
}

/** A row's segments, or its parts' bars, each in its part's colour. */
const segmentNodes = (bar: Bar, slot: number, at: StackAt): SceneNode[] =>
	placesOf(bar, { layout: at.layout, slot, arrange: at.arrange }).map((place) => ({
		kind: "rect",
		part: "bar",
		key: segmentKey(place.cell.column, bar),
		...place.box,
		fill: colorOf(place.cell.column, at),
		radius: cornersOf(place, at.arrange),
	}));

/** A row's total past its bar's end, when the totals are written and the row's is known. */
function totalNodes(bar: Bar, slot: number, at: StackAt): SceneNode[] {
	const { layout } = at;
	if (layout.write === undefined || bar.total === null) return [];
	return rowValue(layout.write(bar.total), {
		left: layout.x(0),
		right: barEnd(bar, layout),
		toRight: true,
		y: layout.frame.middle(slot),
		frame: layout.frame,
		env: at.env,
	});
}

/** One row: its name, and its segments and total when it has values to draw. */
export const rowNodes = (bar: Bar, slot: number, at: StackAt): SceneNode[] => [
	rowName(bar.label, { frame: at.layout.frame, slot, env: at.env, key: keyOf(bar) }),
	...segmentNodes(bar, slot, at),
	...totalNodes(bar, slot, at),
];
