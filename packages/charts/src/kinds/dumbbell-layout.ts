import { max } from "d3-array";
import { drawable } from "../data/clean";
import type { Env, Header, Measure } from "../data/types";
import { headerHeight } from "../layout/frame";
import { X_ROOM } from "../marks/axes";
import { type Place, placeOn, type ValueAxis, valueAxis } from "../scale/value";
import { TYPE } from "../theme";
import { type DumbbellRow, type Numbers, VALUE } from "./dumbbell-row";

// Where a dumbbell's rows go. The names take at most a share of the width, and the numbers
// beside the dots take at most a share each side. When even that leaves the plot too narrow to
// read, the numbers then are left out first, then the numbers now, before the plot is squeezed:
// a dot's place says more than its number.

const NAME = { size: TYPE.label };
const ROW = { most: 34, least: 20 };
/** The room the key of the two dots takes under the header. */
const KEY = 26;
const SOURCE_ROOM = 22;
/** Room between a dot's centre and the edge of its number. */
const OFF = 11;
/** The least width a plot is let go to while numbers can still be left out. */
const PLOT = 40;
/** The most of the width the numbers take on each side. */
const NUMBERS = 0.25;

export type DumbbellLayout = {
	names: number;
	from: number;
	to: number;
	axis: ValueAxis;
	top: number;
	rowHeight: number;
	/** How many rows fit, the line that counts the rest among them. */
	fit: number;
	numbers: Numbers;
	x: Place;
};

/** A row with any end that is not finite left empty, as a missing end is. */
export const cleanRow = (row: DumbbellRow): DumbbellRow => ({
	label: row.label,
	from: drawable(row.from),
	to: drawable(row.to),
});

/** The widest of some texts in a font; no spread, so any number of rows is safe. */
const widest = (texts: readonly string[], font: { size: number; weight?: number }, env: Env) =>
	max(texts, (t) => env.measure(t, font)) ?? 0;

/** The room each side of the plot for the numbers each choice writes, held to its share. */
function roomFor(rows: readonly DumbbellRow[], at: { measure: Measure; env: Env }) {
	const text = (v: number | null) => (v === null ? [] : [`${at.measure.text(v)} ↑`]);
	const now = rows.flatMap((r) => text(r.to));
	const then = rows.flatMap((r) => text(r.from));
	const cap = at.env.width * NUMBERS;
	const side = (texts: readonly string[]) =>
		Math.min(cap, Math.ceil(widest(texts, VALUE, at.env)) + OFF);
	return { both: side([...now, ...then]), to: side(now), none: OFF };
}

/** Where the rows go, how wide the names are, and where a value sits along a row. */
export function layoutOf(
	rows: readonly DumbbellRow[],
	options: Header & { measure: Measure },
	env: Env,
): DumbbellLayout {
	const labels = rows.map((r) => r.label);
	const names = Math.ceil(Math.min(env.width * 0.38, widest(labels, NAME, env)));
	const rooms = roomFor(rows, { measure: options.measure, env });
	const plotWith = (room: number) => env.width - names - 12 - 2 * room;
	const numbers: Numbers =
		(["both", "to"] as const).find((n) => plotWith(rooms[n]) >= PLOT) ?? "none";
	const room = rooms[numbers];
	const values = rows.flatMap((r) => [r.from, r.to].filter((v): v is number => v !== null));
	const from = names + 12 + room;
	const to = Math.max(from + 1, env.width - room);
	const axis = valueAxis(values, { zero: "near", count: 4 });
	const top = headerHeight(options) + KEY;
	const tall = env.height - top - X_ROOM - (options.source === undefined ? 0 : SOURCE_ROOM);
	const rowHeight = Math.max(ROW.least, Math.min(ROW.most, tall / Math.max(1, rows.length)));
	const fit = Math.max(0, Math.floor(tall / rowHeight));
	return { names, from, to, axis, top, rowHeight, fit, numbers, x: placeOn(axis, from, to) };
}
