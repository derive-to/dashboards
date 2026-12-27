import {
	cellDigits,
	currencyOf,
	displayOf,
	isRecord,
	MINUS,
	type ResultCell,
	type ResultColumn,
	wholePlaces,
} from "@derive-to/dashboards-core";
import { amountExact, pointsExact, pointsText, type Went, wentFor } from "../change-text";
import { formatCell, numberSent } from "../format";
import { headlineWriterOf } from "../headline";
import type { Messages } from "../messages";
import { type Difference, exactDifference, exactDigits } from "./exact";

// How a value moved from what it was in the period before: which way, how far as a reader
// takes it in (a percent of where it was for an amount, points for a rate), and the change as
// it is, exact. A number tile's line under its headline and a table's cell both say it from
// here, so a change reads the same wherever it is written.

/** What a change is written with: the widget (whether amounts are written in full), and the words and the locale. */
type MovedFormat = {
	widget: { kind?: string; display?: unknown };
	messages: Messages;
	locale?: string | undefined;
	timeZone?: string | undefined;
	percentPlaces?: number | undefined;
};

/**
 * A cell as its number is read: a number a driver sent as text, in a column of numbers, is its
 * digits, as the headline above writes it (`numberSent`). Any other cell is itself.
 */
export function readOf(cell: ResultCell | undefined, column: ResultColumn): ResultCell | undefined {
	const sent = typeof cell === "string" ? numberSent(cell, column) : undefined;
	return sent === undefined ? cell : { t: "decimal", v: sent.v };
}

/** A cell's number as it is held: a float, or an exact amount's digits read as one. */
const held = (cell: ResultCell | undefined): number =>
	cell !== null && typeof cell === "object" && "v" in cell ? Number(cell.v) : Number.NaN;

/**
 * A cell as a number to compare, for the change against the period before. None for what is no
 * amount: no value, words, and a float that is not a number or has no end (NaN, an infinity).
 */
export const numberOf = (cell: ResultCell | undefined): number | undefined => {
	const value = typeof cell === "number" ? cell : held(cell);
	return Number.isFinite(value) ? value : undefined;
};

/**
 * Two floats that agree to this many parts are one number written twice: the average of 0.1,
 * 0.2 and 0.6 is 0.30000000000000004, which did not move from 0.3.
 */
const FLOAT_NOISE = 1e-12;

/**
 * now − was of two floats as each is written (the shortest digits that read back as it), so
 * 0.440000001 less 0.44 is 0.000000001, where the floats' own difference is 9.99999971718E−10.
 * None when either is not written as a plain decimal.
 */
function writtenDifference(now: ResultCell | undefined, was: ResultCell): ResultCell | undefined {
	const [a, b] = [cellDigits(now), cellDigits(was)];
	return a === undefined || b === undefined ? undefined : exactDifference(a, b, "decimal").size;
}

/**
 * now − was in floats, for values that are not exact digits. None when either is no number to
 * compare, or their difference is past what a float holds: the line then says only what it was.
 * Which way it went, whether it moved at all and how far a reader takes it to have moved are
 * the floats' own; how far it moved as it is, is by their written digits where they have them.
 */
function floatDifference(now: ResultCell | undefined, was: ResultCell): Difference | undefined {
	const [x, y] = [numberOf(now), numberOf(was)];
	if (x === undefined || y === undefined || !Number.isFinite(x - y)) return undefined;
	const size = Math.abs(x - y);
	const same = size <= FLOAT_NOISE * Math.max(Math.abs(x), Math.abs(y));
	const written = writtenDifference(now, was);
	return { sign: same ? 0 : Math.sign(x - y), size, ...(written === undefined ? {} : { written }) };
}

/**
 * now − was exactly, where both are exact digits and their column is not one of floats (a 2^53
 * amount that moved by 1 moved by 1). A column of floats is held to a float's figures though
 * its values be whole numbers: 1,000,000,000,001 did not move from 1,000,000,000,000 there.
 */
function exactOf(
	now: ResultCell | undefined,
	was: ResultCell,
	column: ResultColumn,
): Difference | undefined {
	const [a, b] = [exactDigits(now), exactDigits(was)];
	if (column.type === "float" || a === undefined || b === undefined) return undefined;
	const type = typeof now === "object" && now !== null && "t" in now ? now.t : "decimal";
	return exactDifference(a, b, type);
}

/**
 * now − was, exactly where it can be (`exactOf`), else in floats; its sign and its size as a
 * cell to format. Undefined when either is not a number, and for a rate whose move no float
 * holds (exact digits past a float's range): its points cannot be written, and as an amount it
 * would read as an infinite percent, so the line says only what it was.
 */
export function difference(
	now: ResultCell | undefined,
	was: ResultCell,
	column: ResultColumn,
): Difference | undefined {
	const delta = exactOf(now, was, column) ?? floatDifference(now, was);
	const unwritable = column.format === "percent" && numberOf(delta?.size) === undefined;
	return unwritable ? undefined : delta;
}

/**
 * The size of a rate's change, as its column holds its values (a fraction of one, or points).
 * Two floats' change is read from their written digits, so half a tenth of a point is that
 * whatever rate it moved from, where the floats' own difference falls a hair to either side.
 * None for a column that is no rate.
 */
const rateSize = (delta: Difference, column: ResultColumn): number | undefined =>
	column.format === "percent" ? numberOf(delta.written ?? delta.size) : undefined;

/** The share from which the amount says more: a hundredfold is 10,000%, which no one takes in. */
const MOST_SHARE = 100;

/** The places a change is written to: this tile's own (`display.changePlaces`), else the provider's for a percent. */
function changePlaces({ widget, percentPlaces }: MovedFormat): number | undefined {
	const own = widget.kind === "number" && isRecord(widget.display) ? widget.display : {};
	return displayOf("number", own).changePlaces ?? percentPlaces;
}

/** The least share worth writing: half a unit of the last place it is written to, which is two unless asked. */
const leastShare = (places = 2) => 0.5 / 10 ** (wholePlaces(places) + 2);

/**
 * An amount's change as a share of where it was ("14%"), written as any percent is: none from
 * nothing or from less than nothing, where a share says nothing, none where the share is too
 * small to write (an amount of 2^53 that moved by 1), and none from a hundredfold up (a move
 * from next to nothing). The amount is said then.
 */
function shareText(size: ResultCell, was: ResultCell, props: MovedFormat): string | undefined {
	const [moved, base] = [numberOf(size), numberOf(was)];
	if (moved === undefined || base === undefined || base <= 0) return undefined;
	const share = moved / base;
	// Too small to write, a hundredfold or more, or past what a number holds: the amount says it.
	const places = changePlaces(props);
	if (!(share >= leastShare(places)) || share >= MOST_SHARE) return undefined;
	const column = { format: "percent", fraction: true } as const;
	return formatCell(share, places === undefined ? column : { ...column, places }, props);
}

/** What a move is written for: its column, the tile, and the headline it stands beside. */
export type MovedAt = { column: ResultColumn; props: MovedFormat; now: ResultCell };

/**
 * An amount that moved, written beside the headline: a length of time in the unit the headline
 * is written in ("0.8 days" by "4.8 days", never "19.2 hr"). It is written by its own size, not
 * in the headline's places: a move of 51 cents under "$27,001" is "$0.51", never "$1".
 */
function amountMoved(size: ResultCell, at: MovedAt): string {
	const shown = numberOf(at.now);
	const beside = shown === undefined ? at.column : { ...at.column, beside: shown };
	return headlineWriterOf(at.props.widget)(size, beside, at.props);
}

/** How far the number moved, as a reader takes it in: points for a rate, else a share, else the amount. */
function movedText(delta: Difference, was: ResultCell, at: MovedAt) {
	const { column, props } = at;
	const rate = rateSize(delta, column);
	if (rate !== undefined) return pointsText(rate, column, props, changePlaces(props));
	return shareText(delta.size, was, props) ?? amountMoved(delta.size, at);
}

export type Moved = {
	way: "up" | "down";
	/** How far, as a reader takes it in ("14.5%"), and as the exact amount with its sign ("+462"). */
	size: string;
	exact: string;
	/**
	 * The exact amount as it is said aloud: the exact one, but a float's change, whose every
	 * figure is noise to a listener, as the headline writes it ("+0.17", not "+0.173873079693").
	 */
	said: string;
	/** For the better or the worse, where the column says which way is better. */
	went?: Went;
};

/**
 * The change as it is, without a sign, for whoever asks: a rate's in points, never as a percent
 * of a percent. Points take up to two decimal places, money uses the currency's minor units,
 * and an exact count keeps all of its digits.
 */
function exactText(delta: Difference, column: ResultColumn, props: MovedFormat) {
	// Two floats' change is by their written digits, to the figures a float keeps.
	const float = delta.written !== undefined;
	const size = delta.written ?? delta.size;
	return rateSize(delta, column) === undefined
		? amountExact(size, column, { ...props, float })
		: pointsExact(size, column, { ...props, float });
}

/**
 * The size of a change of floats with figures past what a reader takes in, in no currency and
 * of no rate or length of time; none for any other change, which is said exact.
 */
function floatAmount(delta: Difference, column: ResultColumn): number | undefined {
	const { size } = delta;
	if (typeof size !== "number" || Number.isInteger(size)) return undefined;
	const plain = rateSize(delta, column) === undefined && column.format !== "duration";
	return plain && currencyOf(column.unit) === undefined ? size : undefined;
}

/** The change said aloud: a float's as the headline writes it, with the exact one's sign; else the exact one. */
const saidOf = (float: number | undefined, exact: string, at: MovedAt) =>
	float === undefined ? exact : `${exact.slice(0, 1)}${amountMoved(float, at)}`;

/** How the number moved from what it was, or undefined when it did not. */
export function movedOf(delta: Difference, was: ResultCell, at: MovedAt): Moved | undefined {
	if (delta.sign === 0) return undefined;
	const up = delta.sign > 0;
	// The size is written without a sign of its own, even of a column that is itself a change:
	// the line says which way with its arrow and its word, and the exact amount with one sign.
	const { signed: _signed, ...plain } = at.column;
	const way = up ? "up" : "down";
	const went = wentFor(at.column, way);
	const sign = up ? "+" : MINUS;
	const exact = `${sign}${exactText(delta, plain, at.props)}`;
	return {
		way,
		size: movedText(delta, was, { ...at, column: plain }),
		exact,
		said: saidOf(floatAmount(delta, plain), exact, { ...at, column: plain }),
		...(went === undefined ? {} : { went }),
	};
}

/**
 * How a value moved from what it was, as the line under a number tile says it: for a host's own
 * headline over a chart, so a card and a chart of one number never say two changes. None where
 * it did not move, or where either is no number.
 */
export function valueChange(
	now: ResultCell,
	was: ResultCell,
	at: Omit<MovedAt, "now">,
): Moved | undefined {
	const [read, before] = [readOf(now, at.column), readOf(was, at.column) ?? null];
	const delta = difference(read, before, at.column);
	return delta && movedOf(delta, before, { ...at, now: read ?? null });
}
