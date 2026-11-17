import type { Env, Measure } from "../data/types";
import type { Box, Paint, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { BAD, GOOD, INK, MUTED, SURFACE, TYPE } from "../theme";

// One row of a dumbbell: where a thing was (a hollow dot) and where it is now (a filled dot),
// joined by a bar. The bar and the filled dot are the good colour when the change went the way
// the measure wants and the bad one when it did not; the arrow beside the value says which way
// it went, so the colour is never the only sign.

export type DumbbellRow = { label: string; from: number | null; to: number | null };

/** What a row is drawn in: where values sit, the row's box and the names' width. */
export type RowAt = {
	x: (value: number) => number;
	box: Box;
	names: number;
	/** The leftmost and rightmost a value's number may reach. */
	min: number;
	max: number;
	measure: Measure;
	/** The colour of a change with no better way, or of a dot with nothing to compare. */
	neutral: Paint;
	/** Which numbers are written: both, the value now only, or none when the room is short. */
	numbers: Numbers;
	env: Env;
};

/** Which numbers a row writes beside its dots. */
export type Numbers = "both" | "to" | "none";

const NAME = { size: TYPE.label };
export const VALUE = { size: TYPE.value, weight: 500 };
const FROM = { size: TYPE.value };
const DOT = 5;
const BAR = 4;
/** Room between a dot and its number. */
const OFF = DOT + 6;

/** A change's colour: good, bad, or the one hue when the measure has no better way. */
export function changePaint(row: DumbbellRow, at: Pick<RowAt, "measure" | "neutral">): Paint {
	if (row.from === null || row.to === null || at.measure.better === undefined) return at.neutral;
	if (row.to === row.from) return MUTED;
	const up = row.to > row.from;
	return up === (at.measure.better === "up") ? GOOD : BAD;
}

/** The arrow beside a value: which way it moved. */
const arrowOf = (row: DumbbellRow) =>
	row.from === null || row.to === null || row.to === row.from
		? ""
		: row.to > row.from
			? " ↑"
			: " ↓";

/** A number beside a dot, on one side; nothing when it would leave the room it has. */
function number(
	text: string,
	at: { x: number; y: number; right: boolean; font: typeof FROM; fill: Paint; row: RowAt },
): SceneNode[] {
	const width = at.row.env.measure(text, at.font);
	const x = at.right ? at.x + OFF : at.x - OFF;
	const fits = at.right ? x + width <= at.row.max : x - width >= at.row.min;
	if (!fits) return [];
	return [
		{
			kind: "text",
			part: at.font === VALUE ? "value" : "from-value",
			x,
			y: at.y,
			text,
			size: at.font.size,
			...(at.font === VALUE ? { weight: 500 } : {}),
			fill: at.fill,
			anchor: at.right ? "start" : "end",
			baseline: "middle",
		},
	];
}

/** A hollow dot (where it was) or a filled one (where it is). */
function dot(x: number, y: number, look: { hollow: boolean; color: Paint }): SceneNode {
	return {
		kind: "circle",
		part: look.hollow ? "from" : "to",
		cx: x,
		cy: y,
		r: look.hollow ? DOT - 1 : DOT,
		fill: look.hollow ? SURFACE : look.color,
		stroke: look.hollow ? MUTED : SURFACE,
		strokeWidth: look.hollow ? 2 : 1.5,
	};
}

/** The bar between the two dots, when the row has both. */
function bar(row: DumbbellRow, at: { y: number; color: Paint; row: RowAt }): SceneNode[] {
	if (row.from === null || row.to === null) return [];
	const a = at.row.x(row.from);
	const b = at.row.x(row.to);
	return [
		{
			kind: "rect",
			part: "bar",
			key: row.label,
			x: Math.min(a, b),
			y: at.y - BAR / 2,
			width: Math.abs(b - a),
			height: BAR,
			radius: BAR / 2,
			fill: at.color,
			opacity: 0.5,
		},
	];
}

/**
 * The numbers beside a row's dots, as many as the room lets it write. The number at `to` is
 * written past it, on the side away from `from`; `from`'s on its far side.
 */
function numbers(row: DumbbellRow, at: RowAt, y: number): SceneNode[] {
	const text = at.measure.text;
	const rises = row.from === null || row.to === null || row.to >= row.from;
	const now =
		row.to === null || at.numbers === "none"
			? []
			: number(`${text(row.to)}${arrowOf(row)}`, {
					x: at.x(row.to),
					y,
					right: rises,
					font: VALUE,
					fill: INK,
					row: at,
				});
	const then =
		row.from === null || at.numbers !== "both"
			? []
			: number(text(row.from), {
					x: at.x(row.from),
					y,
					right: !rises || row.to === null,
					font: FROM,
					fill: MUTED,
					row: at,
				});
	return [...now, ...then];
}

/** A row: its name, the bar, both dots and their numbers on their outer sides. */
export function rowNodes(row: DumbbellRow, at: RowAt): SceneNode[] {
	const y = at.box.y + at.box.height / 2;
	const color = changePaint(row, at);
	return [
		{
			kind: "text",
			part: "name",
			x: 0,
			y,
			text: fitText(row.label, at.names, NAME, at.env.measure),
			size: TYPE.label,
			fill: INK,
			baseline: "middle",
		},
		...bar(row, { y, color, row: at }),
		...(row.from === null ? [] : [dot(at.x(row.from), y, { hollow: true, color })]),
		...(row.to === null ? [] : [dot(at.x(row.to), y, { hollow: false, color })]),
		...numbers(row, at, y),
	];
}
