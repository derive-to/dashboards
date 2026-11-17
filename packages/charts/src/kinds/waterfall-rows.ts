import type { Env, Measure, Words } from "../data/types";
import type { Place } from "../scale/value";
import type { HoverStop, Paint, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { BAD, GOOD, INK, MUTED, TYPE } from "../theme";
import type { Span } from "./waterfall-walk";

// One waterfall row's marks: its name, its bar and its value, and what a pointer finds on it. A
// row with no value is its name alone. The bar's colour and the side its number sits on follow
// the step's own sign, not the running total's, so a change too small to move a large total
// still reads as the change it is.

const NAME = { size: TYPE.label };
const VALUE = { size: TYPE.value, weight: 500 };
/** How strong a total's quiet bar is. */
const QUIET = 0.85;

/** Where the rows go: the names' width, the bars' ends, a value's place, and each row's size. */
export type WaterfallLayout = {
	names: number;
	from: number;
	to: number;
	x: Place;
	rowHeight: number;
	thick: number;
	top: number;
	/** How many rows fit, the line that counts the rest among them. */
	fit: number;
};

export type RowPlace = {
	measure: Measure;
	env: Env;
	words: Words;
	layout: WaterfallLayout;
	/** The row's place in the data, and its middle. */
	index: number;
	mid: number;
	text: string;
};

/** Which way a bar runs from its start to its data end: 1 to the right, -1 to the left, 0 not at all. */
const wayOf = (span: Span) => Math.sign(span.change);

/** A bar's colour: quiet for a total, good or bad for a change by the measure's `better`. */
function paintOf(span: Span, measure: Measure): Paint {
	if (span.total) return MUTED;
	const way = wayOf(span);
	if (way === 0) return MUTED;
	return way > 0 === (measure.better !== "down") ? GOOD : BAD;
}

/** One row: its name, and its bar and value when it has one. */
export function rowNodes(label: string, span: Span, at: RowPlace): SceneNode[] {
	const { layout, mid } = at;
	const name: SceneNode = {
		kind: "text",
		part: "name",
		key: String(at.index),
		x: 0,
		y: mid,
		text: fitText(label, layout.names, NAME, at.env.measure),
		size: TYPE.label,
		fill: INK,
		baseline: "middle",
	};
	if (!span.known) return [name];
	const ends = [layout.x(span.from), layout.x(span.to)];
	const left = Math.min(ends[0] ?? 0, ends[1] ?? 0);
	const right = Math.max(ends[0] ?? 0, ends[1] ?? 0);
	const toRight = span.total ? span.to >= 0 : wayOf(span) >= 0;
	return [
		name,
		{
			kind: "rect",
			part: span.total ? "total" : "change",
			key: String(at.index),
			x: left,
			y: mid - layout.thick / 2,
			width: Math.max(1, right - left),
			height: layout.thick,
			fill: paintOf(span, at.measure),
			radius: toRight ? [0, 3, 3, 0] : [3, 0, 0, 3],
			...(span.total ? { opacity: QUIET } : {}),
		},
		...valueNodes({ left, right, toRight }, at),
	];
}

/** The value past the bar's far end, or past its near end when the far side has no room. */
function valueNodes(bar: { left: number; right: number; toRight: boolean }, at: RowPlace) {
	const wide = at.env.measure(at.text, VALUE);
	const right = { x: bar.right + 6, anchor: "start" as const };
	const left = { x: bar.left - 6, anchor: "end" as const };
	const fits = (side: typeof right | typeof left) =>
		side.anchor === "start" ? side.x + wide <= at.env.width : side.x - wide >= at.layout.names + 8;
	const side = (bar.toRight ? [right, left] : [left, right]).find((s) => fits(s));
	if (side === undefined) return [];
	const node: SceneNode = {
		kind: "text",
		part: "value",
		...side,
		y: at.mid,
		text: at.text,
		size: TYPE.value,
		weight: 500,
		fill: INK,
		baseline: "middle",
	};
	return [node];
}

/** What a pointer finds on a row: the step's value, and the running total after it. */
export function stopOf(label: string, span: Span, at: RowPlace): HoverStop {
	const { layout, mid, measure } = at;
	return {
		x: layout.from,
		y: mid,
		title: label,
		band: { x: 0, y: mid - layout.rowHeight / 2, width: at.env.width, height: layout.rowHeight },
		items: span.known
			? [
					{
						key: String(at.index),
						label: measure.label,
						value: at.text,
						color: paintOf(span, measure),
						x: layout.x(span.to),
						y: mid,
						aside: at.words.runningTotal(measure.text(span.to)),
					},
				]
			: [],
	};
}
