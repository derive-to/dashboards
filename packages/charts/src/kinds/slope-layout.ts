import type { Env, Header } from "../data/types";
import { wordsOf } from "../data/words";
import { widestReach } from "../marks/dot";
import type { Box } from "../scene/types";
import { type Font, widest } from "../text/measure";
import { LINE, SPACE, TEXT } from "../theme";
import type { DumbbellRow } from "./dumbbell-data";
import { type RowFrame, rowFrame, type Slotted, slotsOf, slotted } from "./row-chart";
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

// Where a slope chart's marks go. Down: the shared rows, one slot a row on each side, under the
// two columns' names. When the rows do not all fit, the top places of either side are kept, and
// each side counts its rest in a line where its rows were cut; a row kept for its place on the
// other side stands under that line, with the place it holds. Across: each side's columns of
// words, and between them the stretch the lines cross. As the width shrinks the words give way
// in turn, so the lines keep their room: the value's change first, then the values, then the
// names are cut, then the places moved go so the names keep a few letters; with no room even
// for that there is no chart.

/** A row's dot: its radius, small enough that two columns of them a row apart stay apart. */
export const DOT = 4;
/** The room from a dot's middle to its outer edge, filled or hollow. */
export const DOT_REACH = widestReach(DOT);

/** The room the two columns' names take over the rows: a line of the small grey words, and a gap. */
export const HEAD_ROOM = LINE.tick + SPACE.gutter;

/**
 * The room the lines keep between the two columns of dots: a fifth of the width, so the words
 * never squeeze the slopes flat against each other, and never less than about four dots across,
 * under which a steep line and a level one read alike.
 */
const LINES = { share: 0.2, least: 48 };

/**
 * The least width a cut name is given: room for two of the widest letters and the ellipsis, so
 * a cut name never runs into the column beside it.
 */
const LEAST_NAME = 3.5 * TEXT.name.size;

/**
 * The share of the width a name cut beside the values keeps, each side: about twenty letters in
 * a wide picture. Names that cannot keep it are cut only once the values are gone.
 */
const KEPT = 0.2;

/**
 * The least width a slope chart is drawn in: two places, two names of a few letters and the
 * lines between need about this. It is the width at which every kind with something to draw
 * draws it.
 */
export const LEAST_WIDTH = 240;

/** A pixel kept between the last word and the picture's right edge. */
const EDGE = 1;

/**
 * How each word of a row is set: the place and the value then quiet, the name and the places
 * moved in ink, the value now with the weight of a value, the value's own change quiet.
 */
export const SET = {
	place: TEXT.tick,
	name: TEXT.name,
	was: TEXT.tick,
	now: TEXT.value,
	moved: TEXT.name,
	change: TEXT.tick,
} as const;

/**
 * What is written beside the names and places, most first: the values and the value's change;
 * the values; the places moved alone; nothing.
 */
export type Written = "all" | "values" | "moved" | "names";
const LADDER: readonly Written[] = ["all", "values", "moved", "names"];

/** What a choice of words writes. */
const writes = (written: Written) => ({
	values: written === "all" || written === "values",
	moved: written !== "names",
	change: written === "all",
});

/** A side's rows drawn, each in its slot, and the line that counts the rest. */
export type Side = {
	kept: Slotted<Placed>[];
	/** The slot of the line that counts the side's rows left out, and how many they are. */
	moreSlot: number;
	more: number;
};

/** Where one side's words and dots stand across. */
export type Column = {
	/** Where the side's words start and end: its name over the rows and its counting line lie between. */
	start: number;
	end: number;
	dot: number;
	/** Where a place ends, where a name starts, and how wide a name may be. */
	place: number;
	name: number;
	names: number;
	/** Where a value ends; none when the values are not written. */
	value: number | undefined;
};

/** Where both sides stand, and what is written: on the right, where the places moved start and the value's change ends. */
export type Columns = {
	written: Written;
	from: Column;
	to: Column;
	moved: number | undefined;
	change: number | undefined;
};

export type SlopeLayout = {
	frame: RowFrame;
	plot: Box;
	sides: Record<End, Side>;
	/** The rows drawn: in the order now, then those on the left only. */
	rows: DumbbellRow[];
	/** Where the columns stand; none when the picture is too narrow for them. */
	columns: Columns | undefined;
};

/** What a slope chart is laid out by: how it is read, its header, and the rows it is about. */
export type Arranged = Reads & Header & { focus?: readonly string[] | undefined };

/** A slope chart's rows: under the names of its two columns. */
export const rowRule = (header: Header) => ({ header, above: HEAD_ROOM, labelsOf: () => [] });

/** The rows on either side, in the order now, then those on the left only: the order a reader steps through. */
const inOrder = (orders: Orders) => [
	...orders.to.map((one) => one.row),
	...orders.from.filter((one) => one.row.to === null).map((one) => one.row),
];

/**
 * Which rows are drawn in so many slots a side: all, when each side's fit; else the top places
 * of either side, taken in turn (the first then, the first now, the second then), for as long
 * as both sides still have a slot for each of their rows kept and one for the line that counts
 * the rest. A row in focus is kept before any other: it is what the chart is about.
 */
function keptOf(orders: Orders, fit: number, matters: (row: DumbbellRow) => boolean) {
	const all = inOrder(orders);
	if (Math.max(orders.from.length, orders.to.length) <= fit) return new Set(all);
	const turns = Array.from({ length: Math.max(orders.from.length, orders.to.length) }, (_v, i) => [
		orders.from[i]?.row,
		orders.to[i]?.row,
	]).flat();
	const kept = new Set<DumbbellRow>();
	const count = { from: 0, to: 0 };
	const slotsWith = (row: DumbbellRow, end: End) => {
		const rows = count[end] + (row[end] === null ? 0 : 1);
		return rows + (rows < orders[end].length ? 1 : 0);
	};
	for (const row of [...all.filter((one) => matters(one)), ...turns]) {
		if (row === undefined || kept.has(row)) continue;
		if (slotsWith(row, "from") > fit || slotsWith(row, "to") > fit) break;
		kept.add(row);
		count.from += row.from === null ? 0 : 1;
		count.to += row.to === null ? 0 : 1;
	}
	return kept;
}

/** One side's rows drawn in their slots, the line that counts the rest where the first of them was cut. */
function sideOf(placed: readonly Placed[], kept: ReadonlySet<DumbbellRow>): Side {
	const drawn = placed.filter((one) => kept.has(one.row));
	return { ...slotted(placed, drawn), more: placed.length - drawn.length };
}

/** How many slots a side takes: down to its last row, or to its counting line when that is last. */
const slotsIn = (side: Side) => Math.max(slotsOf(side.kept), side.more > 0 ? side.moreSlot + 1 : 0);

/** How wide each column's words are, as the rows drawn write them. */
type Widths = {
	place: Record<End, number>;
	name: Record<End, number>;
	value: Record<End, number>;
	moved: number;
	change: number;
	/** The least a side's names are cut to: a cut name's, or what its counting line needs past the places. */
	least: Record<End, number>;
};

/** A width with a gap before it, or nothing for a column with no words. */
const gapped = (width: number, gap: number) => (width > 0 ? width + gap : 0);

/**
 * The widths of a side's own columns. Its names' column also holds the side's name over the
 * rows; with the places beside it, it holds the line that counts the rows left out, which is
 * always written whole.
 */
function sideWidths(side: Side, end: End, at: { says: Arranged; env: Env }) {
	const { says, env } = at;
	const wide = (texts: readonly string[], font: Font) =>
		Math.ceil(widest(texts, font, env.measure));
	const rows = side.kept.map(({ row }) => row);
	const place = wide(
		rows.flatMap((one) => (one.place === undefined ? [] : [String(one.place)])),
		SET.place,
	);
	const more = side.more > 0 ? wide([wordsOf(env).more(side.more)], TEXT.tick) : 0;
	const counting = Math.max(0, more - gapped(place, SPACE.value));
	const head = wide([end === "from" ? says.fromLabel : says.toLabel], TEXT.tick);
	return {
		place,
		name: Math.max(
			wide(
				rows.map((one) => one.row.label),
				SET.name,
			),
			head,
			counting,
		),
		value: wide(
			rows.map((one) => says.measure.text(one.value)),
			end === "from" ? SET.was : SET.now,
		),
		least: Math.max(LEAST_NAME, counting),
	};
}

/** The widths of every column, as the rows drawn write them. */
function widthsOf(
	sides: Record<End, Side>,
	at: { says: Arranged; orders: Orders; env: Env },
): Widths {
	const from = sideWidths(sides.from, "from", at);
	const to = sideWidths(sides.to, "to", at);
	const wide = (texts: readonly string[], font: Font) =>
		Math.ceil(widest(texts, font, at.env.measure));
	const now = sides.to.kept.map(({ row }) => row.row);
	return {
		place: { from: from.place, to: to.place },
		name: { from: from.name, to: to.name },
		value: { from: from.value, to: to.value },
		least: { from: from.least, to: to.least },
		moved: wide(
			now.flatMap((row) => {
				const moved = movedOf(row, at.orders);
				return moved === undefined ? [] : [movedText(moved)];
			}),
			SET.moved,
		),
		change: wide(
			now.flatMap((row) => changeText(row, at.says) ?? []),
			SET.change,
		),
	};
}

/** The width everything but the names and the lines takes, for a choice of words. */
function fixedOf(written: Written, widths: Widths): number {
	const has = writes(written);
	const places = gapped(widths.place.from, SPACE.value) + gapped(widths.place.to, SPACE.value);
	const dots = 2 * (SPACE.value + DOT_REACH);
	const values = has.values
		? gapped(widths.value.from, SPACE.names) + gapped(widths.value.to, SPACE.names)
		: 0;
	const moved = has.moved ? gapped(widths.moved, SPACE.names) : 0;
	const change = has.change ? gapped(widths.change, SPACE.gutter) : 0;
	return places + dots + values + moved + change + EDGE;
}

/**
 * How wide each side's names are for a choice of words, in a width: whole, when the lines keep
 * their room; else, when names may be cut (`cut`), each side cut to its share of what is left,
 * never under a cut name's least. Beside values a cut name keeps a good length (`KEPT`), or the
 * values go first. None when the choice does not fit.
 */
function namesFor(written: Written, widths: Widths, at: { width: number; cut: boolean }) {
	const { width } = at;
	const room = width - fixedOf(written, widths) - Math.max(LINES.least, LINES.share * width);
	const want = widths.name;
	if (want.from + want.to <= room) return want;
	const share = (end: End) =>
		Math.min(want[end], Math.floor(Math.max(room / 2, room - want[across(end)])));
	const names = { from: share("from"), to: share("to") };
	const kept = writes(written).values ? KEPT * width : 0;
	const fits = (end: End) => names[end] >= Math.min(want[end], Math.max(widths.least[end], kept));
	return at.cut && fits("from") && fits("to") ? names : undefined;
}

/** Where the columns stand for a choice of words and its names' widths: the lines take the room left. */
function placedAt(
	written: Written,
	widths: Widths,
	at: { names: Record<End, number>; width: number },
): Columns {
	const has = writes(written);
	const { names } = at;
	const stretch = at.width - fixedOf(written, widths) - names.from - names.to;
	const valued = (end: End) => (has.values ? gapped(widths.value[end], SPACE.names) : 0);
	const fromName = gapped(widths.place.from, SPACE.value);
	const fromEnd = fromName + names.from + valued("from");
	const fromDot = fromEnd + SPACE.value + DOT_REACH;
	const toDot = fromDot + stretch;
	const toStart = toDot + DOT_REACH + SPACE.value;
	const toName = toStart + gapped(widths.place.to, SPACE.value);
	const toValue = toName + names.to + valued("to");
	const movedEnd = toValue + (has.moved ? gapped(widths.moved, SPACE.names) : 0);
	return {
		written,
		from: {
			start: 0,
			end: fromEnd,
			dot: fromDot,
			place: widths.place.from,
			name: fromName,
			names: names.from,
			value: has.values && widths.value.from > 0 ? fromEnd : undefined,
		},
		to: {
			start: toStart,
			end: at.width - EDGE,
			dot: toDot,
			place: toStart + widths.place.to,
			name: toName,
			names: names.to,
			value: has.values && widths.value.to > 0 ? toValue : undefined,
		},
		moved: has.moved && widths.moved > 0 ? movedEnd - widths.moved : undefined,
		change: has.change && widths.change > 0 ? at.width - EDGE : undefined,
	};
}

/**
 * Where the columns stand in a width, by the first choice that fits. With every name whole: the
 * values and their change, then the values, then the places moved alone. Only then are names
 * cut. Names too long to be whole even with the values gone are cut beside the values instead,
 * where they keep a good length: giving the values up would not have saved them. Else they are
 * cut beside the places moved, and last with those gone too. None when nothing fits.
 */
function columnsOf(widths: Widths, width: number): Columns | undefined {
	if (width < LEAST_WIDTH) return undefined;
	const whole = LADDER.filter((written) => written !== "names");
	const tries = [
		...whole.map((written) => ({ written, cut: false })),
		...LADDER.map((written) => ({ written, cut: true })),
	];
	for (const { written, cut } of tries) {
		const names = namesFor(written, widths, { width, cut });
		if (names !== undefined) return placedAt(written, widths, { names, width });
	}
	return undefined;
}

/** Where a slope chart's rows and columns go, and which rows are drawn. */
export function layoutOf(orders: Orders, says: Arranged, env: Env): SlopeLayout {
	const count = Math.max(orders.from.length, orders.to.length);
	const frame = rowFrame(
		Array.from({ length: count }, () => ""),
		rowRule(says),
		env,
	);
	const { focus } = says;
	const kept = keptOf(orders, frame.fit, (row) => focus !== undefined && inFocus(row, focus));
	const sides = { from: sideOf(orders.from, kept), to: sideOf(orders.to, kept) };
	const slots = Math.max(slotsIn(sides.from), slotsIn(sides.to));
	return {
		frame,
		plot: { x: 0, y: frame.top, width: env.width, height: Math.max(1, slots * frame.rowHeight) },
		sides,
		rows: inOrder(orders).filter((row) => kept.has(row)),
		columns: columnsOf(widthsOf(sides, { says, orders, env }), env.width),
	};
}
