import { keyOf } from "../data/rows";
import type { Env } from "../data/types";
import { wordsOf } from "../data/words";
import { dot } from "../marks/dot";
import { moreLine } from "../marks/more";
import type { Paint, SceneNode } from "../scene/types";
import { fitOrNone, fitted, wholeOf } from "../text/measure";
import { LINE, MARK, MUTED, OTHER, SPACE, TEXT } from "../theme";
import type { DumbbellRow } from "./dumbbell-data";
import {
	across,
	changeText,
	type End,
	inFocus,
	movedOf,
	movedText,
	type Orders,
	type Placed,
	type Reads,
} from "./slope-data";
import {
	type Columns,
	DOT,
	DOT_REACH,
	HEAD_ROOM,
	SET,
	type Side,
	type SlopeLayout,
} from "./slope-layout";

// A slope chart's marks. Each side is a list: a row's place, small and grey, its name, its
// value, and a dot where its line meets the list. One straight line joins a row's two dots, so
// rows that moved alike run side by side and lines cross where the order changed. A line that
// changed place wears the chart's own colour, and one that kept its place is grey; nothing is
// coloured good or bad, since a row can gain value and still lose a place. A row with a value on
// one side only has a hollow dot there and no line, and where its line would have run the words
// say which column it is not in. Every mark of a row carries the row's key, so a renderer can
// draw one row alone over the rest.

/** What a slope chart's marks are drawn with: where things go, how the rows read, and its colour. */
export type SlopeAt = Reads & {
	layout: SlopeLayout;
	columns: Columns;
	orders: Orders;
	/** The rows to keep in colour, by key; every row when left out. */
	focus: readonly string[] | undefined;
	/** The chart's own colour: a row's that changed place. */
	own: Paint;
	env: Env;
};

/**
 * A row's colour: Other's grey for Other, which holds no place, and for a row out of focus; the
 * chart's own where its place changed; grey where it kept its place, or has one side only and so
 * no move to show.
 */
export function colorOf(row: DumbbellRow, at: Pick<SlopeAt, "orders" | "focus" | "own">): Paint {
	if (row.other === true || !inFocus(row, at.focus)) return OTHER;
	const moved = movedOf(row, at.orders);
	return moved === undefined || moved === 0 ? MUTED : at.own;
}

/** The names of the two columns, each over its side's names, cut to its side. */
export function headNodes(at: SlopeAt): SceneNode[] {
	const { frame } = at.layout;
	return (["from", "to"] as const).map((end) => {
		const column = at.columns[end];
		const label = end === "from" ? at.fromLabel : at.toLabel;
		return {
			kind: "text",
			part: "column",
			x: column.name,
			y: frame.top - HEAD_ROOM + LINE.tick / 2,
			...fitted(label, column.end - column.name, TEXT.tick, at.env.measure),
			...TEXT.tick,
			baseline: "middle",
		};
	});
}

/** One word of a row: set at its row's height, keyed by its row. */
const word = (key: string, y: number) => ({
	kind: "text" as const,
	key,
	y,
	baseline: "middle" as const,
});

/**
 * A row's place, ending where its column ends. It is set from its left edge: a place is no
 * value on an axis, and two rows that share one write the same number twice down the column.
 */
function placeNode(one: Placed, at: { x: number; y: number; env: Env }): SceneNode[] {
	if (one.place === undefined) return [];
	const text = String(one.place);
	const x = at.x - at.env.measure(text, SET.place);
	return [{ ...word(keyOf(one.row), at.y), part: "tick", x, text, ...SET.place }];
}

/** On the right, after the value: the places moved with their arrow, in ink, and the value's own change, in grey. */
function movedNodes(row: DumbbellRow, y: number, at: SlopeAt): SceneNode[] {
	const { columns } = at;
	const key = keyOf(row);
	const moved = movedOf(row, at.orders);
	const change = changeText(row, at);
	return [
		...(columns.moved === undefined || moved === undefined
			? []
			: [
					{
						...word(key, y),
						part: "change" as const,
						x: columns.moved,
						text: movedText(moved),
						...SET.moved,
					},
				]),
		...(columns.change === undefined || change === undefined
			? []
			: [
					{
						...word(key, y),
						part: "change" as const,
						x: columns.change,
						anchor: "end" as const,
						text: change,
						...SET.change,
					},
				]),
	];
}

/** A row on one side: its place, its name, its value, and its dot, hollow when the other side has none. */
function sideNodes(one: Placed, slot: number, end: End, at: SlopeAt): SceneNode[] {
	const { row } = one;
	const column = at.columns[end];
	const y = at.layout.frame.middle(slot);
	const key = keyOf(row);
	return [
		...placeNode(one, { x: column.place, y, env: at.env }),
		{
			...word(key, y),
			part: "name",
			x: column.name,
			...fitted(row.label, column.names, SET.name, at.env.measure),
			...SET.name,
		},
		...(column.value === undefined
			? []
			: [
					{
						...word(key, y),
						part: "value" as const,
						x: column.value,
						anchor: "end" as const,
						text: at.measure.text(one.value),
						...(end === "from" ? SET.was : SET.now),
					},
				]),
		...(end === "to" ? movedNodes(row, y, at) : []),
		dot({
			x: column.dot,
			y,
			r: DOT,
			color: colorOf(row, at),
			hollow: row[across(end)] === null,
			part: end,
			key,
		}),
	];
}

/** Each side's rows, the left side's first. */
export function rowNodes(at: SlopeAt): SceneNode[] {
	return (["from", "to"] as const).flatMap((end) =>
		at.layout.sides[end].kept.flatMap(({ row, slot }) => sideNodes(row, slot, end, at)),
	);
}

/** The slot each row drawn is in, on a side. */
export const slotsOn = (side: Side) => new Map(side.kept.map(({ row, slot }) => [row.row, slot]));

/**
 * The lines: one a row drawn on both sides, straight from its dot then to its dot now. The grey
 * ones are drawn first, so a line that moved is never under one that did not.
 */
export function linkNodes(at: SlopeAt): SceneNode[] {
	const { frame, sides } = at.layout;
	const now = slotsOn(sides.to);
	const links = sides.from.kept.flatMap(({ row, slot }) => {
		const other = now.get(row.row);
		return other === undefined
			? []
			: [{ row: row.row, y1: frame.middle(slot), y2: frame.middle(other) }];
	});
	const paints = new Map(links.map((link) => [link.row, colorOf(link.row, at)]));
	const moved = (row: DumbbellRow) => (paints.get(row) === at.own ? 1 : 0);
	return links
		.toSorted((a, b) => moved(a.row) - moved(b.row))
		.map(({ row, y1, y2 }) => {
			const stroke = paints.get(row) ?? MUTED;
			return {
				kind: "line",
				part: "link",
				key: keyOf(row),
				x1: at.columns.from.dot,
				y1,
				x2: at.columns.to.dot,
				y2,
				stroke,
				strokeWidth: stroke === at.own ? MARK.line : MARK.context,
			};
		});
}

/**
 * The least room the words for a missing side are cut to: "not in" and the start of the
 * column's name. With less they are left out, and the hollow dot and the tooltip say it.
 */
const LEAST_NOTE = 5 * TEXT.tick.size;

/**
 * Beside a hollow dot, where the row's line would have run: the words that say which column it
 * is not in. They say no more than that: a missing value does not say a row is new, or gone.
 * They may run the stretch to the other column's dots; where the two sides each have such a row
 * in one slot, each keeps to its own half, so the two never meet.
 */
export function lostNodes(at: SlopeAt): SceneNode[] {
	const { columns, layout, env } = at;
	const words = wordsOf(env).slope;
	const clear = DOT_REACH + SPACE.value;
	const stretch = columns.to.dot - columns.from.dot;
	const lone = (end: End) =>
		layout.sides[end].kept.filter(({ row }) => row.row[across(end)] === null);
	const slots = {
		from: new Set(lone("from").map((one) => one.slot)),
		to: new Set(lone("to").map((one) => one.slot)),
	};
	return (["from", "to"] as const).flatMap((end) =>
		lone(end).flatMap(({ row, slot }) => {
			const shared = slots[across(end)].has(slot);
			const whole = words.notIn(end === "from" ? at.toLabel : at.fromLabel);
			const text = fitOrNone(whole, {
				width: shared ? stretch / 2 - clear - SPACE.value / 2 : stretch - 2 * clear,
				least: LEAST_NOTE,
				font: TEXT.tick,
				measure: env.measure,
			});
			if (text === undefined) return [];
			return [
				{
					...word(keyOf(row.row), layout.frame.middle(slot)),
					part: "change" as const,
					x: columns[end].dot + (end === "from" ? clear : -clear),
					anchor: end === "from" ? ("start" as const) : ("end" as const),
					text,
					...wholeOf(text, whole),
					...TEXT.tick,
					halo: true,
				},
			];
		}),
	);
}

/**
 * Each side's line that counts its rows left out, where they were cut: under the names when it
 * fits there whole, as the next row of the list would stand, else from the side's first column,
 * where the layout kept it room.
 */
export function moreNodes(at: SlopeAt): SceneNode[] {
	const { frame, sides } = at.layout;
	return (["from", "to"] as const).flatMap((end) => {
		const column = at.columns[end];
		const { more } = sides[end];
		const wide = at.env.measure(wordsOf(at.env).more(more), TEXT.tick);
		const x = fitsFrom(column.name, column.end, wide) ? column.name : column.start;
		return moreLine(more, {
			x,
			y: frame.middle(sides[end].moreSlot),
			width: column.end - x,
			env: at.env,
		});
	});
}

/** Whether words of a width fit between two places. */
const fitsFrom = (from: number, to: number, wide: number) => from + wide <= to;
