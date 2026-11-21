import {
	MINUS,
	parseTextTime,
	type ResultCell,
	type ResultColumn,
	type TileAnswer,
} from "@derive-to/dashboards-core";
import { formatCell, writerIn } from "../format";
import { type Difference, exactDifference, exactDigits } from "./exact";
import type { TileRendererProps } from "./props";

// Under a headline number: how it moved against the period before. A reader takes it in at a
// glance: which way (an arrow and a word, never a colour alone), by how much against where it
// was (a percent for an amount, points for a rate), from what, and over which period. The
// change as an amount stays exact, a pointer away and in the mark's name.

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
 * now − was in floats, for values that are not exact digits. None when either is no number to
 * compare, or their difference is past what a float holds: the line then says only what it was.
 */
function floatDifference(now: ResultCell | undefined, was: ResultCell): Difference | undefined {
	const [x, y] = [numberOf(now), numberOf(was)];
	if (x === undefined || y === undefined || !Number.isFinite(x - y)) return undefined;
	const size = Math.abs(x - y);
	const same = size <= FLOAT_NOISE * Math.max(Math.abs(x), Math.abs(y));
	return { sign: same ? 0 : Math.sign(x - y), size };
}

/**
 * now − was, exactly when both are exact (a 2^53 amount that moved by 1 moved by 1), else in
 * floats; its sign and its size as a cell to format. Undefined when either is not a number.
 */
function difference(now: ResultCell | undefined, was: ResultCell): Difference | undefined {
	const [a, b] = [exactDigits(now), exactDigits(was)];
	if (a === undefined || b === undefined) return floatDifference(now, was);
	const type = typeof now === "object" && now !== null && "t" in now ? now.t : "decimal";
	return exactDifference(a, b, type);
}

/**
 * A rate's change in points, as a number: the difference of two percents, which is no percent
 * of anything. None for a column that is no rate.
 */
function pointsOf(delta: Difference, column: ResultColumn): number | undefined {
	const size = column.format === "percent" ? numberOf(delta.size) : undefined;
	return size === undefined ? undefined : size * (column.fraction === true ? 100 : 1);
}

/** The least move in points written to a tenth: under it a tenth would read as no move at all. */
const LEAST_TENTH = 0.05;

/** The least move in points written at all: under it a hundredth would read as none, too. */
const LEAST_HUNDREDTH = 0.005;

type Words = Pick<TileRendererProps, "locale" | "messages">;

/** A number of points to at most so many places after the point ("2.2 pts"). */
const pointsTo = (places: number, points: number, { locale, messages }: Words) =>
	messages.changePoints(
		writerIn(locale).styled({ minimumFractionDigits: 0, maximumFractionDigits: places }, points),
	);

/**
 * A rate's change in points as a reader takes it in: to a tenth of a point, a smaller move to a
 * hundredth (0.04 pts), and one smaller than that as less than a hundredth, never as none and
 * never in the figures of a float (1E−7 pts). The number writer does the rounding.
 */
function pointsText(points: number, props: Words): string {
	if (points >= LEAST_TENTH) return pointsTo(1, points, props);
	if (points >= LEAST_HUNDREDTH) return pointsTo(2, points, props);
	return props.messages.changeUnder(pointsTo(2, 0.01, props));
}

/** The figures a rate's exact change keeps: past them a float's own noise would be written. */
const EXACT_FIGURES = 6;

/** A rate's change in points as it is, for whoever asks: 2.27 pts where the line says 2.3. */
const pointsExact = (points: number, { locale, messages }: Words) =>
	messages.changePoints(
		writerIn(locale).styled({ maximumSignificantDigits: EXACT_FIGURES }, points),
	);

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

/** How far the number moved, as a reader takes it in: points for a rate, else a share, else the amount. */
function movedText(
	delta: Difference,
	was: ResultCell,
	at: { column: ResultColumn; props: TileRendererProps },
) {
	const { column, props } = at;
	const points = pointsOf(delta, column);
	if (points !== undefined) return pointsText(points, props);
	return shareText(delta.size, was, props) ?? formatCell(delta.size, column, props);
}

const DAY_MICROS = 86_400_000_000;

/** Whole days between two instants, to the nearest: a clock change shifts an end by an hour, not a day. */
const daysBetween = (from: bigint, to: bigint) => Math.round(Number(to - from) / DAY_MICROS);

/** A range's two ends as instants; none when there is no range, or an end is not a time. */
function endsOf(range: { from: string; to: string } | undefined) {
	const [from, to] = [range?.from, range?.to].map((text) => parseTextTime(text ?? ""));
	return from === undefined || to === undefined ? undefined : { from, to };
}

type Ends = { from: bigint; to: bigint };

/** How long a span is, in days and parts of one. */
const daysIn = (from: bigint, to: bigint) => Number(to - from) / DAY_MICROS;

/** From this many days a period is about a month, and may differ from the one after it by a month's days. */
const MONTH = 28;

/** How far two periods of about a month may differ in length and still be one after the other: a month is 28 to 31 days. */
const MONTH_SLACK = 3;

/** How far a clock change moves the end of a day: an hour, in a few places two. */
const CLOCK_SLACK = 1 / 12;

/**
 * Whether a period is the one just before another, `days` between their starts: it ends where
 * the other starts, and the other is that many days long. It need not end exactly there: an
 * answer that runs to now is read against the period before up to the same hour of its last
 * day, so both may be up to a day short. Their lengths are held to the day, give or take a
 * clock change, and to a month's three days only from a month up: four days are not the period
 * just before a single day, nor a week one day two weeks back.
 */
function justBefore(before: Ends, own: Ends, days: number): boolean {
	const short = daysIn(before.to, own.from);
	const long = daysIn(own.from, own.to);
	const slack = CLOCK_SLACK + (days >= MONTH ? MONTH_SLACK : 0);
	return short >= 0 && short < 1 && long > days - 1 - slack && long <= days + slack;
}

/**
 * How long the period before is, in days, when it is the one just before the answer's own
 * (`justBefore`): "in the 13 weeks before". None for the same period a year before, which is
 * not before in that sense, and none where a range is not known.
 */
function daysBefore(answer: TileAnswer): number | undefined {
	const before = endsOf(answer.compare?.range);
	const own = before === undefined ? undefined : endsOf(answer.receipt.range);
	if (before === undefined || own === undefined) return undefined;
	const days = daysBetween(before.from, own.from);
	return days > 0 && justBefore(before, own, days) ? days : undefined;
}

type Moved = {
	way: "up" | "down";
	/** How far, as a reader takes it in ("14.5%"), and as the exact amount with its sign ("+462"). */
	size: string;
	exact: string;
};

/** The change itself, without a sign: a rate's in points, never as a percent of a percent; an amount's as an amount. */
function exactText(delta: Difference, column: ResultColumn, props: TileRendererProps) {
	const points = pointsOf(delta, column);
	return points === undefined ? formatCell(delta.size, column, props) : pointsExact(points, props);
}

/** How the number moved, or undefined when it did not, or either value is not a number. */
function movedOf(
	props: TileRendererProps,
	column: ResultColumn,
	was: ResultCell,
): Moved | undefined {
	const delta = difference(props.answer.rows[0]?.[props.answer.columns.indexOf(column)], was);
	if (delta === undefined || delta.sign === 0) return undefined;
	const up = delta.sign > 0;
	return {
		way: up ? "up" : "down",
		size: movedText(delta, was, { column, props }),
		exact: `${up ? "+" : MINUS}${exactText(delta, column, props)}`,
	};
}

const ARROW = { up: "↑", down: "↓" } as const;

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
	const sentence = props.messages.changeSeen({ size: moved.size, ...from });
	const at = sizeAt(sentence, moved.size, from.was);
	const [lead, rest] =
		at === -1 ? [sentence, ""] : [sentence.slice(0, at), sentence.slice(at + moved.size.length)];
	return (
		<>
			<span className="dd-number-way" data-way={moved.way} aria-hidden="true">
				{ARROW[moved.way]}
			</span>{" "}
			<span className="dd-sr-only">{word} </span>
			{lead}
			{at === -1 ? null : (
				<span className="dd-number-moved" data-way={moved.way} title={moved.exact}>
					{moved.size}
				</span>
			)}
			{rest}
		</>
	);
}

/** The line in words alone, for the mark's name: "up 14.5% (+462) from 3,189 in the 13 weeks before". */
function spokenOf(moved: Moved | undefined, from: From, props: TileRendererProps): string {
	if (moved === undefined) return props.messages.changeNone(from);
	// The exact change is said only where the size is not it already.
	const exact = moved.size === moved.exact.slice(1) ? undefined : moved.exact;
	return props.messages.changeSaid({ way: moved.way, size: moved.size, exact, ...from });
}

/** Whether the two values can be compared as numbers at all: else the line says only what it was. */
const comparable = (now: ResultCell | undefined, was: ResultCell) =>
	difference(now, was) !== undefined;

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
	const was = row?.[index] ?? null;
	return row === undefined || column === undefined || was === null || noNumber(was)
		? undefined
		: { row, column, was };
}

/** What the line says, to the eye and in the mark's name: how the number moved from what, or only what it was. */
function lineOf(props: TileRendererProps, before: Was, index: number) {
	const { column, was } = before;
	const wasText = formatCell(was, column, props);
	if (!comparable(props.answer.rows[0]?.[index], was)) {
		const only = props.messages.drillBefore(wasText);
		return { seen: only, spoken: only };
	}
	const moved = movedOf(props, column, was);
	const from: From = { was: wasText, days: daysBefore(props.answer) };
	const seen =
		moved === undefined ? (
			props.messages.changeNone(from)
		) : (
			<MovedLine moved={moved} from={from} props={props} />
		);
	return { seen, spoken: spokenOf(moved, from, props) };
}

/**
 * The change against the period before, when the answer compares ("↑ 14% from 3,189 in the 13
 * weeks before"): it opens that period's rows. No value before (a rate over no rows) says
 * nothing, so it is left out.
 */
export function Before(props: TileRendererProps & { index: number }) {
	const before = wasOf(props.answer, props.index);
	if (before === undefined) return null;
	const { seen, spoken } = lineOf(props, before, props.index);
	const marks = props.drill?.props(before.row, before.column.id);
	// Its name says it is the period before of the measure ("Revenue up 14% (+462) from 3,189.
	// Open what is behind it."), not a bare number.
	const name = props.messages.drillMark(`${before.column.label} ${spoken}`);
	const named = marks === undefined ? marks : { ...marks, "aria-label": name };
	return (
		<span className="dd-number-before" {...named}>
			{seen}
		</span>
	);
}
