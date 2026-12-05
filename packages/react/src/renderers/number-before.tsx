import type { ResultCell, ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { betterMark, type Went } from "../change-text";
import { headlineWriterOf } from "../headline";
import { difference, type Moved, movedOf, numberOf, readOf } from "./moved";
import { daysBefore } from "./number-period";
import type { TileRendererProps } from "./props";

// Under a headline number: how it moved against the period before. A reader takes it in at a
// glance: which way (an arrow and a word, never a colour alone), by how much against where it
// was (a percent for an amount, points for a rate), from what, and over which period. The
// change as an amount stays exact, a pointer away and in the mark's name.

const ARROW = { up: "↑", down: "↓" } as const;

/** The word for a change for the better or the worse, in the host's words. */
const wentWord = (went: Went, props: TileRendererProps) =>
	went === "better" ? props.messages.changeBetter : props.messages.changeWorse;

/** What the line is said from: what the value was, and the period before's length when it is the one just before. */
/** What the number moved from: its text, the period before in days, and whether it was nothing at all. */
type From = { was: string; days: number | undefined; none?: true };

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
	// From nothing, a move is said as from none: "up 1,500 from 0" reads as a slip.
	const from: From = {
		was: wasText,
		days: daysBefore(props.answer),
		...(numberOf(was) === 0 ? { none: true as const } : {}),
	};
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
