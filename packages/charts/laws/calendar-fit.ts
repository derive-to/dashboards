import type { CalendarOptions, Env, Scene } from "../src/index";
import { contentBox } from "../src/layout/frame";
import { LINE } from "../src/theme";
import { arrangementOwed, boxesIn, type Owed, weekOf } from "./calendar-cases";

// How large a calendar's squares could be in each way its arrangement may be set out, worked
// out from the dates alone: so many month blocks a row, or so many bands of weeks. A law holds
// the drawn squares to the largest of these, in the room the drawn calendar had.

/** The room between the words over a panel and its squares. */
const HEAD_GAP = 3;
/** The room between two bands. */
const BETWEEN = 10;
/** The largest pitch a square may have. */
const MOST = 40;
/** The most bands a calendar of weeks is cut into. */
const BANDS = 12;

/** The words over a panel: a month's name and the weekdays' initials over a block, a month's name over a band of weeks. */
const HEADS = { blocks: 2 * LINE.tick + HEAD_GAP, weeks: LINE.tick + HEAD_GAP } as const;

/** A square's side at a pitch: the pitch less the room between two squares, 3 from 20, 2 from 12, else 1. */
export const sideAt = (pitch: number) => pitch - (pitch >= 20 ? 3 : pitch >= 12 ? 2 : 1);

/** One way to set the days out: the columns across, and the rows of each band down. */
type Arrangement = { columns: number; bands: readonly number[] };

/** The rows of each band when the months' blocks stand `across` a row. */
const bandsOf = (rows: readonly number[], across: number) =>
	Array.from({ length: Math.ceil(rows.length / across) }, (_v, band) =>
		Math.max(...rows.slice(band * across, (band + 1) * across)),
	);

/** Every number of month blocks a row: seven columns a block and one between two. */
function blockArrangements(owed: readonly Owed[], weekStart: number): Arrangement[] {
	const months = [...Map.groupBy(owed, (day) => day.year * 12 + day.month).values()];
	const rows = months.map((month) => {
		const [first] = month;
		const last = month.at(-1);
		return first === undefined || last === undefined
			? 0
			: weekOf(last, weekStart) - weekOf(first, weekStart) + 1;
	});
	return months.map((_m, i) => ({ columns: (i + 1) * 8 - 1, bands: bandsOf(rows, i + 1) }));
}

/** Every number of bands a span of weeks may be cut into: as many weeks a band as share them out. */
function weekArrangements(owed: readonly Owed[], weekStart: number): Arrangement[] {
	const [first] = owed;
	const last = owed.at(-1);
	if (first === undefined || last === undefined) return [];
	const weeks = weekOf(last, weekStart) - weekOf(first, weekStart) + 1;
	return Array.from({ length: Math.min(weeks, BANDS) }, (_v, i) => {
		const each = Math.ceil(weeks / (i + 1));
		return { columns: each, bands: Array.from({ length: Math.ceil(weeks / each) }, () => 7) };
	});
}

/** The room a calendar's squares and their words had: across, past the weekdays' initials; and down, from under the key. */
type Room = { width: number; height: number; head: number };

/** The side of the largest whole-pixel square an arrangement has in some room. */
function sideIn(arrangement: Arrangement, room: Room): number {
	const { columns, bands } = arrangement;
	const down = bands.reduce((sum, rows) => sum + rows, 0);
	const height = room.height - bands.length * room.head - (bands.length - 1) * BETWEEN;
	return sideAt(Math.floor(Math.min(MOST, room.width / columns, height / down)));
}

/** What a drawn calendar is read from: its scene, its options, its room, and what it owes. */
export type Fit = {
	scene: Scene;
	options: CalendarOptions;
	env: Env;
	owed: readonly Owed[];
	weekStart: number;
};

/**
 * The drawn squares' side, and the side of the largest square each other way to set the same
 * days out would have in the same room. The room is read from the drawing: it starts over the
 * first band's squares by the words over them, and ends at the foot of the header's box; in
 * weeks, the first column stands past the weekdays' initials.
 */
export function sidesOf(fit: Fit): { drawn: number; others: number[] } | undefined {
	const boxes = boxesIn(fit.scene);
	const [one] = boxes;
	if (one === undefined) return undefined;
	const arrangement = arrangementOwed(fit.owed);
	const head = HEADS[arrangement];
	const top = Math.min(...boxes.map((box) => box.y)) - head;
	const box = contentBox(fit.env, fit.options);
	const gutter = arrangement === "weeks" ? Math.min(...boxes.map((b) => b.x)) : 0;
	const room = { width: fit.env.width - gutter, height: box.y + box.height - top, head };
	const ways =
		arrangement === "blocks"
			? blockArrangements(fit.owed, fit.weekStart)
			: weekArrangements(fit.owed, fit.weekStart);
	return { drawn: one.width, others: ways.map((way) => sideIn(way, room)) };
}
