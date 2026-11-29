import { exactText } from "../data/digits";
import { keyOf } from "../data/rows";
import type { Env } from "../data/types";
import { SWATCH, SWATCH_CORNER } from "../marks/legend";
import { type UnseenThing, unseenLine } from "../marks/more";
import { pathRound } from "../scene/markup";
import type { Paint, SceneNode } from "../scene/types";
import { fitted } from "../text/measure";
import { MARK, MUTED, OTHER, roundedEnd, TEXT } from "../theme";
import type { Slice, Whole } from "./parts-data";
import type { PartsLayout, Placed, Segment } from "./parts-layout";
import { type Leader, turns } from "./parts-leaders";
import type { RowWords, Says, Style, Table } from "./parts-table";
import { PAIR } from "./parts-text";

// A parts chart's marks: the bar's segments, parted by a gap of the surface and rounded at the
// bar's two outer ends; the labels beside it, each in ink with its share as the weighty number;
// the leaders that tie a label to its segment, a thin muted tick where one runs straight and
// the part's own colour where a label had to move away; the total, muted, under the right end;
// and the table under the bar. A part's colour is on its segment, its swatch and the leader of
// its moved label only: text is never in a series colour.

/** What a parts chart's marks are drawn with. */
export type PartsAt = Says & {
	layout: PartsLayout;
	whole: Whole;
	/** Each segment's colour, by its slice: two parts may share a key, never a slice. */
	paints: ReadonlyMap<Slice, Paint>;
	env: Env;
};

/** A slice's colour: the one the palette rule gave it, Other's grey when it has none. */
export const colorOf = (slice: Slice, at: Pick<PartsAt, "paints">): Paint =>
	at.paints.get(slice) ?? OTHER;

/** A segment's corners: the bar's two outer ends rounded, the cuts between segments square. */
function cornersOf(i: number, count: number) {
	if (count === 1) return MARK.round;
	if (i === 0) return roundedEnd("left");
	return i === count - 1 ? roundedEnd("right") : 0;
}

/** The bar: one rectangle per segment, in its colour, under its part's key. */
export const segmentNodes = (at: PartsAt): SceneNode[] =>
	at.layout.segments.map((s: Segment, i, all) => ({
		kind: "rect",
		part: "bar",
		key: s.slice.key,
		x: s.x,
		y: at.layout.plot.y,
		width: s.width,
		height: at.layout.plot.height,
		fill: colorOf(s.slice, at),
		radius: cornersOf(i, all.length),
	}));

/**
 * A leader as a path through its points. One that runs straight is a thin muted tick: its label
 * stands by its segment. One that turns across ties a label that had to move away, past other
 * labels and segments: it is drawn in its part's own colour, at a context line's weight and
 * under its part's key, so the eye follows it back to the right segment.
 */
const leaderNode = (leader: Leader, slice: Slice, at: Pick<PartsAt, "paints">): SceneNode => ({
	kind: "path",
	part: "leader",
	d: leader.map(([x, y], i) => `${i === 0 ? "M" : "L"}${pathRound(x)},${pathRound(y)}`).join(""),
	...(turns(leader)
		? { key: slice.key, stroke: colorOf(slice, at), strokeWidth: MARK.context }
		: { stroke: MUTED, strokeWidth: MARK.hair }),
});

/** A label beside the bar: its name, and under it its share and value; and its leader when it has one. */
function labelNodes(placed: Placed, at: Pick<PartsAt, "paints">): SceneNode[] {
	const { label, slice } = placed;
	const line = {
		kind: "text" as const,
		key: slice.key,
		x: placed.x,
		anchor: "middle" as const,
		baseline: "middle" as const,
	};
	return [
		...(placed.leader === undefined ? [] : [leaderNode(placed.leader, slice, at)]),
		{ ...line, part: "name", y: placed.y - PAIR / 2, ...label.name, ...TEXT.name },
		{
			...line,
			part: "share",
			y: placed.y + PAIR / 2,
			text: label.numbers.map((run) => run.text).join(""),
			runs: label.numbers,
			...TEXT.value,
		},
	];
}

/** The labels beside the bar, with their leaders. */
export const labelsOf = (at: PartsAt): SceneNode[] =>
	at.layout.labels.flatMap((placed) => labelNodes(placed, at));

/** The total under the bar's right end, muted, when the layout found room for it. */
export function totalNodes(at: PartsAt): SceneNode[] {
	const { total: place } = at.layout;
	const { total } = at.whole;
	if (place === undefined || total === null) return [];
	const text = at.words.total(exactText(total.value, total.digits, at.measure));
	return [
		{
			kind: "text",
			part: "value",
			...place,
			text,
			...TEXT.tick,
			anchor: "end",
			baseline: "middle",
		},
	];
}

/** One row of the table: a swatch for a part drawn, its name, its value and its share. */
function rowNodes(row: Table["rows"][number], at: PartsAt & { table: Table }): SceneNode[] {
	const { words, y } = row;
	const { columns } = at.table;
	const keyed = words.key === undefined ? {} : { key: words.key };
	const line = { kind: "text" as const, y, baseline: "middle" as const, ...keyed };
	const swatch: SceneNode[] =
		words.slice === undefined
			? []
			: [
					{
						kind: "rect",
						part: "legend",
						key: words.slice.key,
						x: at.layout.plot.x,
						y: y - SWATCH / 2,
						width: SWATCH,
						height: SWATCH,
						radius: SWATCH_CORNER,
						fill: colorOf(words.slice, at),
					},
				];
	const name = fitted(words.name, columns.nameWidth, TEXT.name, at.env.measure);
	const number = (text: string, x: number | undefined, style: Style) =>
		text === "" || x === undefined ? [] : [{ ...line, x, text, ...style, anchor: "end" as const }];
	return [
		...swatch,
		{ ...line, part: "name", x: columns.name, ...name, ...TEXT.name },
		...number(words.value.text, columns.value, words.value.style).map((n) => ({
			...n,
			part: "value" as const,
		})),
		...number(words.share.text, columns.share, words.share.style).map((n) => ({
			...n,
			part: "share" as const,
		})),
	];
}

/** The parts with no segment among rows there was no room for, by key and name, and why. */
export const leftThings = (left: readonly RowWords[]): UnseenThing[] =>
	left.flatMap(({ unseen, name }) =>
		unseen === undefined ? [] : [{ key: keyOf(unseen.part), label: name, why: unseen.why }],
	);

/**
 * The line for the rows there was no room for: the parts with no segment, named by why, as
 * every chart names what it does not draw (`unseenLine`); where shares are written, those with
 * no value or below zero said to be left out of them. A segment always keeps its row, so the
 * line never stands for a colour on the bar.
 */
function leftNodes(table: Table, at: PartsAt): SceneNode[] {
	return unseenLine(leftThings(table.left), {
		x: at.layout.plot.x,
		y: table.moreY,
		width: at.env.width,
		env: at.env,
		shared: at.whole.slices.length > 0,
	});
}

/** The table under the bar, and the line that counts the parts it had no row for. */
export function tableNodes(at: PartsAt): SceneNode[] {
	const { table } = at.layout;
	if (table === undefined) return [];
	return [...table.rows.flatMap((row) => rowNodes(row, { ...at, table })), ...leftNodes(table, at)];
}
