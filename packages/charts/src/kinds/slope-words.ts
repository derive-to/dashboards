import { topAsWritten } from "../data/format";
import { keyOf } from "../data/rows";
import { type AllWords, ENGLISH } from "../data/words";
import { counted, focusSaid, noValue, shownOf, summary } from "../describe";
import type { Box, HoverItem, HoverStop, UnseenRow } from "../scene/types";
import type { DumbbellRow } from "./dumbbell-data";
import {
	across,
	type End,
	inFocus,
	missingOf,
	movedOf,
	type Orders,
	type Reads,
	wholeRows,
} from "./slope-data";
import { DOT_REACH } from "./slope-layout";
import { colorOf, type SlopeAt, slotsOn } from "./slope-marks";

// What a slope chart says besides its marks: what a pointer finds on each row, and the summary
// for a reader who cannot see it. A row is one stop wherever it is pointed at: on its name on
// either side, or on its line. The summary says who rose and who fell furthest up the order,
// with the two values that put them there, and how many rows did not move.

/** What the words of a slope chart are made from: how it is read, and the rows it is about. */
export type Wording = Reads & { focus?: readonly string[] | undefined };

/** How far either side of a row's line a pointer still finds it. */
const REACH = 4;

/** A line as the outline of the thin strip a pointer finds it by, as points in order. */
function stripOf(
	from: { x: number; y: number },
	to: { x: number; y: number },
): (readonly [number, number])[] {
	const [dx, dy] = [to.x - from.x, to.y - from.y];
	const length = Math.hypot(dx, dy);
	const [nx, ny] = [(-dy / length) * REACH, (dx / length) * REACH];
	return [
		[from.x + nx, from.y + ny],
		[to.x + nx, to.y + ny],
		[to.x - nx, to.y - ny],
		[from.x - nx, from.y - ny],
	];
}

/** A row's end drawn on one side: its dot's place, and the box of its words there. */
type Drawn = { end: End; x: number; y: number; box: Box };

/** A row's ends as they are drawn, the left first: one for each side it has a slot on. */
function endsOf(at: SlopeAt, slots: Record<End, number | undefined>): Drawn[] {
	const { frame } = at.layout;
	return (["from", "to"] as const).flatMap((end) => {
		const slot = slots[end];
		if (slot === undefined) return [];
		const column = at.columns[end];
		const left = end === "from" ? column.start : column.dot - DOT_REACH;
		const right = end === "from" ? column.dot + DOT_REACH : column.end;
		const box = { ...frame.band(slot), x: left, width: right - left };
		return [{ end, x: column.dot, y: frame.middle(slot), box }];
	});
}

/** A value of a row as a pointer is shown it: at its dot, with the place it holds beside it. */
function itemOf(row: DumbbellRow, drawn: Drawn, at: SlopeAt & { words: AllWords }): HoverItem[] {
	const value = row[drawn.end];
	if (value === null) return [];
	const place = at.orders.place(row, drawn.end);
	return [
		{
			key: drawn.end,
			label: drawn.end === "from" ? at.fromLabel : at.toLabel,
			value: at.measure.text(value),
			color: colorOf(row, at),
			x: drawn.x,
			y: drawn.y,
			...(place === undefined ? {} : { aside: at.words.slope.place(place) }),
		},
	];
}

/**
 * What a pointer finds on a row: its value then and its value now, each with its place. A row
 * drawn on both sides is found on its words on either and along its line, and stands at the
 * line's middle; a row on one side only is found on its words there, and its table says which
 * column it is not in.
 */
function stopOf(
	row: DumbbellRow,
	ends: readonly [Drawn, ...Drawn[]],
	at: SlopeAt & { words: AllWords },
): HoverStop {
	const items = ends.flatMap((drawn) => itemOf(row, drawn, at));
	const stop = { key: keyOf(row), title: row.label, items };
	const [first, second] = ends;
	if (second !== undefined)
		return {
			...stop,
			x: (first.x + second.x) / 2,
			y: (first.y + second.y) / 2,
			outline: stripOf(first, second),
			boxes: [first.box, second.box],
		};
	const missing = across(first.end);
	const column = missing === "from" ? at.fromLabel : at.toLabel;
	return {
		...stop,
		x: first.x,
		y: first.y,
		band: first.box,
		applies: [first.end],
		reasons: { [missing]: at.words.slope.notIn(column) },
	};
}

/** A stop for each row drawn, in the order now and then those on the left only. */
export function stopsOf(at: SlopeAt & { words: AllWords }): HoverStop[] {
	const slots = { from: slotsOn(at.layout.sides.from), to: slotsOn(at.layout.sides.to) };
	return at.layout.rows.flatMap((row) => {
		const [first, ...rest] = endsOf(at, { from: slots.from.get(row), to: slots.to.get(row) });
		return first === undefined ? [] : [stopOf(row, [first, ...rest], at)];
	});
}

/** The rows with no value on either side, as rows of the reader's table: each says it has none in both columns. */
export function unvaluedRows(rows: readonly DumbbellRow[], words: AllWords): UnseenRow[] {
	return rows
		.filter((row) => row.from === null && row.to === null)
		.map((row) => ({
			key: keyOf(row),
			title: row.label,
			items: [
				{ key: "from", value: words.unvalued },
				{ key: "to", value: words.unvalued },
			],
		}));
}

/**
 * The row that moved furthest one way up or down the order, of two rows or more that hold a
 * place on both sides: "Rose most: Reports, 5th to 2nd (400 to 990)". None when the two that
 * moved furthest that way moved alike.
 */
function mostSaid(
	opens: string,
	way: 1 | -1,
	at: { rows: readonly DumbbellRow[]; orders: Orders; says: Reads },
): string | undefined {
	const { orders } = at;
	const movers = wholeRows(at.rows).flatMap((row) => {
		const from = orders.place(row, "from");
		const to = orders.place(row, "to");
		if (from === undefined || to === undefined || row.from === null || row.to === null) return [];
		return [{ row, from, to, was: row.from, now: row.to }];
	});
	const most = topAsWritten(
		movers,
		(one) => way * (one.from - one.to),
		String,
		(one) => way * (one.from - one.to) > 0,
	);
	if (most === undefined) return undefined;
	const { text } = at.says.measure;
	const { place } = ENGLISH.slope;
	const places = `${place(most.from)} to ${place(most.to)}`;
	return `${opens}: ${most.row.label}, ${places} (${text(most.was)} to ${text(most.now)})`;
}

/** How many rows are in one column only, by the name of the column they are not in. */
const notIn = (count: number, column: string) =>
	count > 0 ? `Not in ${column}: ${counted(count, "row")}` : undefined;

/**
 * What a slope chart shows: of what, how many rows it was given and drew, between which two
 * columns, who rose and fell most, how many kept their place, what is in focus, and how many
 * rows are in one column only or have no value at all.
 */
export function describeSlope(
	rows: readonly DumbbellRow[],
	orders: Orders,
	at: Wording & { shown: number },
): string {
	const missing = missingOf(rows);
	const still = wholeRows(rows).filter((row) => movedOf(row, orders) === 0).length;
	const focused =
		at.focus === undefined ? [] : rows.filter((row) => inFocus(row, at.focus)).map((r) => r.label);
	const moves = { rows, orders, says: at };
	// A row with no value has no place to be shown in: only a row with one can be left out.
	const all = at.shown >= rows.length - missing.both;
	return summary(
		[
			`Slope chart of ${at.measure.label}`,
			shownOf(rows.length, all ? rows.length : at.shown, "row"),
			`${at.fromLabel} to ${at.toLabel}`,
		],
		[
			mostSaid("Rose most", 1, moves),
			mostSaid("Fell most", -1, moves),
			still > 0 ? `${counted(still, "row")} did not move` : undefined,
			focusSaid(focused),
			notIn(missing.from, at.fromLabel),
			notIn(missing.to, at.toLabel),
			noValue(missing.both, "row"),
		],
	);
}
