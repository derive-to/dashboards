import {
	MINUS,
	parseTextTime,
	type ResultCell,
	type ResultColumn,
	type TileAnswer,
} from "@derive-to/dashboards-core";
import { formatCell } from "../format";
import { headlineWriterOf } from "../headline";
import { type Difference, exactDifference, exactDigits } from "./exact";
import type { TileRendererProps } from "./props";

// Under a headline number: how it moved against the period before. A reader takes it in at a
// glance: which way (an arrow and a word, never a colour alone), by how much against where it
// was (a percent for an amount, points for a rate), from what, and over which period. The
// change as an amount stays exact, a pointer away and in the mark's name.

/** A cell as a number, for the change against the period before. */
const numberOf = (cell: ResultCell | undefined): number | undefined => {
	if (typeof cell === "number") return cell;
	if (cell !== null && typeof cell === "object" && "v" in cell) return Number(cell.v);
	return undefined;
};

/** now − was in floats, for values that are not exact digits. */
function floatDifference(now: ResultCell | undefined, was: ResultCell): Difference | undefined {
	const [x, y] = [numberOf(now), numberOf(was)];
	if (x === undefined || y === undefined) return undefined;
	return { sign: Math.sign(x - y), size: Math.abs(x - y) };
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

/** A rate's change in points: the difference of two percents, which is no percent of anything. */
function pointsText(size: ResultCell, column: ResultColumn, props: TileRendererProps): string {
	const points = (numberOf(size) ?? 0) * (column.fraction === true ? 100 : 1);
	const written = formatCell(Math.round(points * 10) / 10, { type: "float" }, props);
	return props.messages.changePoints(written);
}

/** The least share worth writing: under a twentieth of a percent it would read as no change. */
const LEAST_SHARE = 0.0005;

/**
 * An amount's change as a share of where it was ("14%"), written as any percent is: none from
 * nothing or from less than nothing, where a share says nothing, and none where the share is
 * too small to write (an amount of 2^53 that moved by 1). The amount is said then.
 */
function shareText(
	size: ResultCell,
	was: ResultCell,
	props: TileRendererProps,
): string | undefined {
	const [moved, base] = [numberOf(size), numberOf(was)];
	if (moved === undefined || base === undefined || base <= 0) return undefined;
	const share = moved / base;
	if (!(share >= LEAST_SHARE)) return undefined;
	return formatCell(share, { format: "percent", fraction: true }, props);
}

/** How far the number moved, as a reader takes it in: points for a rate, else a share, else the amount. */
function movedText(
	delta: Difference,
	was: ResultCell,
	at: { column: ResultColumn; props: TileRendererProps },
) {
	const { column, props } = at;
	if (column.format === "percent") return pointsText(delta.size, column, props);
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

/** How far two periods of about a month may differ in length and still be one after the other: a month is 28 to 31 days. */
const MONTH_SLACK = 3;

/**
 * How long the period before is, in days, when it is the one just before the answer's own:
 * "in the 13 weeks before". It is that when it starts as far before the answer's start as the
 * answer is long, and ends by then. It need not end exactly there: an answer that runs to now
 * is read against the period before up to the same hour of its last day. None for the same
 * period a year before, which is not before in that sense, and none where a range is not known.
 */
function daysBefore(answer: TileAnswer): number | undefined {
	const before = endsOf(answer.compare?.range);
	const own = before === undefined ? undefined : endsOf(answer.receipt.range);
	if (before === undefined || own === undefined) return undefined;
	const apart = daysBetween(before.from, own.from);
	const long = Math.ceil(Number(own.to - own.from) / DAY_MICROS);
	return before.to <= own.from && Math.abs(apart - long) <= MONTH_SLACK ? apart : undefined;
}

/** What follows the change: what it was, and over which period when that is the one just before. */
function fromText(wasText: string, props: TileRendererProps): string {
	const days = daysBefore(props.answer);
	return days === undefined || days <= 0 ? wasText : props.messages.beforeWhen(wasText, days);
}

type Moved = {
	way: "up" | "down";
	/** How far, as a reader takes it in ("14.5%"), and as the exact amount with its sign ("+462"). */
	size: string;
	exact: string;
};

/** How the number moved, or undefined when it did not, or either value is not a number. */
function movedOf(
	props: TileRendererProps,
	column: ResultColumn,
	was: ResultCell,
): Moved | undefined {
	const delta = difference(props.answer.rows[0]?.[props.answer.columns.indexOf(column)], was);
	if (delta === undefined || delta.sign === 0) return undefined;
	const up = delta.sign > 0;
	// The size is written without a sign of its own, even of a column that is itself a change:
	// the line says which way with its arrow and its word, and the exact amount with one sign.
	const { signed: _signed, ...plain } = column;
	return {
		way: up ? "up" : "down",
		size: movedText(delta, was, { column: plain, props }),
		exact: `${up ? "+" : MINUS}${formatCell(delta.size, plain, props)}`,
	};
}

const ARROW = { up: "↑", down: "↓" } as const;

/** The line when the number moved: the arrow and the word for it, how far, then from what. */
function MovedLine({
	moved,
	from,
	props,
}: {
	moved: Moved;
	from: string;
	props: TileRendererProps;
}) {
	const word = moved.way === "up" ? props.messages.changeUp : props.messages.changeDown;
	return (
		<>
			<span className="dd-number-moved" data-way={moved.way} title={moved.exact}>
				<span aria-hidden="true">{ARROW[moved.way]}</span>{" "}
				<span className="dd-sr-only">{word} </span>
				{moved.size}
			</span>{" "}
			{props.messages.beforeFrom(from)}
		</>
	);
}

/** The line in words alone, for the mark's name: "up 14.5% (+462) from 3,189 in the 13 weeks before". */
function spokenOf(moved: Moved | undefined, from: string, props: TileRendererProps): string {
	if (moved === undefined) return props.messages.beforeSame(from);
	const word = moved.way === "up" ? props.messages.changeUp : props.messages.changeDown;
	const exact = moved.size === moved.exact.slice(1) ? "" : ` (${moved.exact})`;
	return `${word} ${moved.size}${exact} ${props.messages.beforeFrom(from)}`;
}

/** Whether the two values can be compared as numbers at all: else the line says only what it was. */
const comparable = (now: ResultCell | undefined, was: ResultCell) =>
	difference(now, was) !== undefined;

/** The period before of a number tile's large value: its row, its column and what the value was. */
type Was = { row: readonly ResultCell[]; column: ResultColumn; was: ResultCell };

/** What the answer says of the period before, for the column shown large; none when it says nothing. */
function wasOf(answer: TileAnswer, index: number): Was | undefined {
	const row = answer.compare?.rows[0];
	const column = answer.columns[index];
	const was = row?.[index] ?? null;
	return row === undefined || column === undefined || was === null
		? undefined
		: { row, column, was };
}

/** What the line says, to the eye and in the mark's name: how the number moved from what, or only what it was. */
function lineOf(props: TileRendererProps, before: Was, index: number) {
	const { column, was } = before;
	// What it was is read against the headline, so it is written as the headline is.
	const wasText = headlineWriterOf(props.widget)(was, column, props);
	if (!comparable(props.answer.rows[0]?.[index], was)) {
		const only = props.messages.drillBefore(wasText);
		return { seen: only, spoken: only };
	}
	const moved = movedOf(props, column, was);
	const from = fromText(wasText, props);
	const seen =
		moved === undefined ? (
			props.messages.beforeSame(from)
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
