import {
	cellDigits,
	MINUS,
	type ResultCell,
	type ResultColumn,
	type TileAnswer,
} from "@derive-to/dashboards-core";
import {
	amountExact,
	betterMark,
	pointsExact,
	pointsText,
	type Went,
	wentFor,
} from "../change-text";
import { formatCell, numberSent } from "../format";
import { headlineWriterOf } from "../headline";
import { type Difference, exactDifference, exactDigits } from "./exact";
import { daysBefore } from "./number-period";
import type { TileRendererProps } from "./props";

// Under a headline number: how it moved against the period before. A reader takes it in at a
// glance: which way (an arrow and a word, never a colour alone), by how much against where it
// was (a percent for an amount, points for a rate), from what, and over which period. The
// change as an amount stays exact, a pointer away and in the mark's name.

/**
 * A cell as its number is read: a number a driver sent as text, in a column of numbers, is its
 * digits, as the headline above writes it (`numberSent`). Any other cell is itself.
 */
function readOf(cell: ResultCell | undefined, column: ResultColumn): ResultCell | undefined {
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
const numberOf = (cell: ResultCell | undefined): number | undefined => {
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
function difference(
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

/** The least share worth writing: under a twentieth of a percent it would read as no change. */
const LEAST_SHARE = 0.0005;

/** The share from which the amount says more: a hundredfold is 10,000%, which no one takes in. */
const MOST_SHARE = 100;

/**
 * An amount's change as a share of where it was ("14%"), written as any percent is: none from
 * nothing or from less than nothing, where a share says nothing, none where the share is too
 * small to write (an amount of 2^53 that moved by 1), and none from a hundredfold up (a move
 * from next to nothing). The amount is said then.
 */
function shareText(
	size: ResultCell,
	was: ResultCell,
	props: TileRendererProps,
): string | undefined {
	const [moved, base] = [numberOf(size), numberOf(was)];
	if (moved === undefined || base === undefined || base <= 0) return undefined;
	const share = moved / base;
	// Too small to write, a hundredfold or more, or past what a number holds: the amount says it.
	if (!(share >= LEAST_SHARE) || share >= MOST_SHARE) return undefined;
	return formatCell(share, { format: "percent", fraction: true }, props);
}

/** What a move is written for: its column, the tile, and the headline it stands beside. */
type MovedAt = { column: ResultColumn; props: TileRendererProps; now: ResultCell };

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
	if (rate !== undefined) return pointsText(rate, column, props);
	return shareText(delta.size, was, props) ?? amountMoved(delta.size, at);
}

type Moved = {
	way: "up" | "down";
	/** How far, as a reader takes it in ("14.5%"), and as the exact amount with its sign ("+462"). */
	size: string;
	exact: string;
	/** For the better or the worse, where the column says which way is better. */
	went?: Went;
};

/**
 * The change as it is, without a sign, for whoever asks: a rate's in points, never as a percent
 * of a percent; an amount's with every digit it holds, where the line itself rounds.
 */
function exactText(delta: Difference, column: ResultColumn, props: TileRendererProps) {
	// Two floats' change is by their written digits, to the figures a float keeps.
	const float = delta.written !== undefined;
	const size = delta.written ?? delta.size;
	return rateSize(delta, column) === undefined
		? amountExact(size, column, { ...props, float })
		: pointsExact(size, column, { ...props, float });
}

/** How the number moved from what it was, or undefined when it did not. */
function movedOf(delta: Difference, was: ResultCell, at: MovedAt): Moved | undefined {
	if (delta.sign === 0) return undefined;
	const up = delta.sign > 0;
	// The size is written without a sign of its own, even of a column that is itself a change:
	// the line says which way with its arrow and its word, and the exact amount with one sign.
	const { signed: _signed, ...plain } = at.column;
	const way = up ? "up" : "down";
	const went = wentFor(at.column, way);
	return {
		way,
		size: movedText(delta, was, { ...at, column: plain }),
		exact: `${up ? "+" : MINUS}${exactText(delta, plain, at.props)}`,
		...(went === undefined ? {} : { went }),
	};
}

const ARROW = { up: "↑", down: "↓" } as const;

/** The word for a change for the better or the worse, in the host's words. */
const wentWord = (went: Went, props: TileRendererProps) =>
	went === "better" ? props.messages.changeBetter : props.messages.changeWorse;

/** What the line is said from: what the value was, and the period before's length when it is the one just before. */
type From = { was: string; days: number | undefined };

/** Every place a part is written in a sentence. */
function placesOf(sentence: string, part: string): number[] {
	const places: number[] = [];
	for (let at = sentence.indexOf(part); at !== -1; at = sentence.indexOf(part, at + 1))
		places.push(at);
	return places;
}

/**
 * Where a sentence wrote the size: its first writing that leaves room for what the number
 * moved from. A sentence may say that first, and its figures may hold the size's ("−17" holds
 * "17"), so the first match alone could set apart a piece of the wrong number. None when the
 * sentence does not write the size.
 */
function sizeAt(sentence: string, size: string, was: string): number {
	const sizes = placesOf(sentence, size);
	const froms = placesOf(sentence, was);
	const clear = (at: number) =>
		froms.some((from) => at + size.length <= from || from + was.length <= at);
	return sizes.find((at) => clear(at)) ?? sizes[0] ?? -1;
}

/**
 * The line when the number moved: the arrow and the word for it, then the sentence the host's
 * words make of how far and from what (`changeSeen`). The size is set apart wherever the
 * sentence puts it, since a language may say what it moved from first.
 */
function MovedLine({ moved, from, props }: { moved: Moved; from: From; props: TileRendererProps }) {
	const word = moved.way === "up" ? props.messages.changeUp : props.messages.changeDown;
	const went = moved.went === undefined ? undefined : wentWord(moved.went, props);
	const sentence = props.messages.changeSeen({ size: moved.size, ...from });
	const at = sizeAt(sentence, moved.size, from.was);
	const [lead, rest] =
		at === -1 ? [sentence, ""] : [sentence.slice(0, at), sentence.slice(at + moved.size.length)];
	return (
		<>
			<span
				className="dd-number-way"
				data-way={moved.way}
				{...betterMark(moved.went)}
				title={went}
				aria-hidden="true"
			>
				{ARROW[moved.way]}
			</span>{" "}
			<span className="dd-sr-only">{word} </span>
			{lead}
			{at === -1 ? null : (
				<span
					className="dd-number-moved"
					data-way={moved.way}
					{...betterMark(moved.went)}
					title={moved.exact}
				>
					{moved.size}
				</span>
			)}
			{rest}
			{went === undefined ? null : <span className="dd-sr-only"> ({went})</span>}
		</>
	);
}

/** The line in words alone, for the mark's name: "up 14.5% (+462) from 3,189 in the 13 weeks before". */
function spokenOf(moved: Moved | undefined, from: From, props: TileRendererProps): string {
	if (moved === undefined) return props.messages.changeNone(from);
	// The exact change is said only where the size is not it already.
	const exact = moved.size === moved.exact.slice(1) ? undefined : moved.exact;
	const said = { way: moved.way, size: moved.size, exact, ...from };
	return props.messages.changeSaid(
		moved.went === undefined ? said : { ...said, better: moved.went },
	);
}

/** The period before of a number tile's large value: its row, its column and what the value was. */
type Was = { row: readonly ResultCell[]; column: ResultColumn; was: ResultCell };

/** Whether a cell is a float that is no number to write: NaN, or an infinity. */
const noNumber = (cell: ResultCell) => typeof cell === "number" && !Number.isFinite(cell);

/**
 * What the answer says of the period before, for the column shown large; none when it says
 * nothing, or what it says is no number (a rate over no rows may come back as NaN).
 */
function wasOf(answer: TileAnswer, index: number): Was | undefined {
	const row = answer.compare?.rows[0];
	const column = answer.columns[index];
	if (row === undefined || column === undefined) return undefined;
	const was = readOf(row[index], column) ?? null;
	return was === null || noNumber(was) ? undefined : { row, column, was };
}

/** What the line says, to the eye and in the mark's name: how the number moved from what, or only what it was. */
function lineOf(props: TileRendererProps, before: Was, index: number) {
	const { column, was } = before;
	const read = readOf(props.answer.rows[0]?.[index], column);
	const now = read ?? null;
	// What it was is read against the headline, so it is written as the headline is, in its
	// places: "1,981" then "from 1,732".
	const wasText = headlineWriterOf(props.widget)(was, column, props, now);
	const delta = difference(read, was, column);
	// Values that cannot be compared as numbers at all: the line says only what it was.
	if (delta === undefined) {
		const only = props.messages.drillBefore(wasText);
		return { seen: only, spoken: only, moved: false };
	}
	const moved = movedOf(delta, was, { column, props, now });
	const from: From = { was: wasText, days: daysBefore(props.answer) };
	const seen =
		moved === undefined ? (
			props.messages.changeNone(from)
		) : (
			<MovedLine moved={moved} from={from} props={props} />
		);
	return { seen, spoken: spokenOf(moved, from, props), moved: moved !== undefined };
}

/**
 * The change against the period before, when the answer compares ("↑ 14% from 3,189 in the 13
 * weeks before"): it opens that period's rows. No value before (a rate over no rows) says
 * nothing, so it is left out.
 */
export function Before(props: TileRendererProps & { index: number }) {
	const before = wasOf(props.answer, props.index);
	if (before === undefined) return null;
	const { seen, spoken, moved } = lineOf(props, before, props.index);
	const marks = props.drill?.props(before.row, before.column.id);
	// Its name says it is the period before of the measure ("Revenue up 14% (+462) from 3,189.
	// Open what is behind it."), not a bare number. Where it did not move, what is said is a
	// sentence of its own, so the measure is set off from it ("Revenue: No change from 3,189").
	const name = props.messages.drillMark(`${before.column.label}${moved ? "" : ":"} ${spoken}`);
	const named = marks === undefined ? marks : { ...marks, "aria-label": name };
	return (
		<span className="dd-number-before" {...named}>
			{seen}
		</span>
	);
}
