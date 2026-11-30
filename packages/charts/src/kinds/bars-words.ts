import { said, signed, topAsWritten, writerIn } from "../data/format";
import { keyOf, rankable } from "../data/rows";
import type { Env, Measure, Reference } from "../data/types";
import { wordsOf } from "../data/words";
import { focusSaid, noValue, shownOf, summary, worthSaid } from "../describe";
import type { HoverStop, SceneNode } from "../scene/types";
import { type BarRow, inFocus, textOf } from "./bars-data";
import { type BarAt, colorOf } from "./bars-marks";
import { type Against, differenceOf, farOf, gapOf, type Says, signedOf } from "./bars-read";
import { rowStop } from "./row-chart";

// What ranked bars say: the summary for a reader who cannot see them, what a pointer finds on a
// row, and the line under the chart that names the mark each bar is read against. Read against
// goals, the summary says how many rows reached theirs; read around a level, how many are above
// it; and either way the row furthest to each side, by its distance as the picture writes it.

/** Some words in a row, those there are. */
const joined = (...words: readonly (string | undefined)[]) =>
	words.filter((word) => word !== undefined && word !== "").join(" ");

/** A level by its name and its value ("Average 12.4"); its value alone when it has no name. */
const levelNamed = (level: Reference, measure: Measure) =>
	joined(level.label, measure.text(level.value));

/** What a row read against a goal says beside its value: how much of the goal it is, or how far from it. */
function goalAside(value: number, goal: number, at: BarAt & { what: string }): string {
	const words = wordsOf(at.env);
	const share = value / goal;
	// A share of a goal at zero or below, or of a share, says nothing true: how far is said.
	const whole = at.measure.share !== true && goal > 0 && Number.isFinite(share);
	return whole
		? words.bars.ofGoal(at.percent(share), at.what)
		: joined(signedOf(gapOf(value, goal, at)), words.versus(at.what));
}

/**
 * What a row's value is read against, said beside it: around a level, its signed difference and
 * the level ("+3.1 vs Average 12.4"); against a goal, how much of it the value is ("92% of Quota
 * 120"); against a tick, the tick ("vs all plans 30%"). Nothing for a row read against nothing.
 */
function asideOf(
	row: BarRow,
	value: number,
	at: BarAt & { againstLabel: string | undefined },
): string | undefined {
	const { versus } = wordsOf(at.env);
	if (at.against.kind === "level") {
		const { level } = at.against;
		const far = signedOf(differenceOf({ value, level: level.value }, at));
		return joined(far, versus(levelNamed(level, at.measure)));
	}
	if (row.against === undefined) return undefined;
	const mark = at.measure.text(row.against);
	const what = at.againstLabel === undefined ? mark : `${at.againstLabel} ${mark}`;
	return at.against.kind === "goal" ? goalAside(value, row.against, { ...at, what }) : versus(what);
}

/** What a pointer finds on a row: its value, and what it is read against. */
export function stopOf(
	row: BarRow,
	slot: number,
	at: BarAt & { againstLabel: string | undefined; nodes: readonly SceneNode[] },
): HoverStop {
	const { measure, frame } = at;
	const read = (value: number) => {
		const aside = asideOf(row, value, at);
		return aside === undefined ? {} : { aside };
	};
	const items =
		row.value === null
			? []
			: [
					{
						key: "value",
						label: measure.label,
						value: textOf(row, row.value, measure),
						color: colorOf(row, at),
						x: at.x(row.value),
						y: frame.middle(slot),
						...read(row.value),
					},
				];
	return rowStop(row.label, { frame, slot, key: keyOf(row), items, nodes: at.nodes, env: at.env });
}

/**
 * The row with the highest value, as the values are written; nothing when the top two read
 * alike. Other is what was left over, not a row to rank: it is never the highest.
 */
function highestOf(rows: readonly BarRow[], measure: Measure): string | undefined {
	const valued = rankable(rows).flatMap((row) =>
		row.value === null ? [] : [{ row, value: row.value }],
	);
	const top = topAsWritten(valued, (one) => one.value, measure.text);
	return top === undefined
		? undefined
		: `Highest: ${top.row.label}, ${textOf(top.row, top.value, measure)}`;
}

/**
 * What ranked bars' words are written with: how their numbers read, what the bars are read
 * against and its name, and the rows in focus.
 */
export type Wording = Says & {
	focus: readonly string[] | undefined;
	against: Against;
	/** The name of what each row's own mark is: its tick, its goal. */
	againstLabel: string | undefined;
};

/** How a count is written in a summary: the sentences are English, so its grouping is too. */
const COUNT = writerIn("en-US");

/** A row read against a number: where it is read from, its value, and the side it lies on as written. */
type Sided = { row: BarRow; from: number; to: number; sign: number };

/** How the row furthest to a side is said: the words before it, the form of its distance, and whether its worth follows. */
type Furthest = { says: Says; words: string; relative: boolean; worth: boolean };

/**
 * The row furthest to one side of what the rows are read against, by its distance as the
 * picture writes it ("Furthest past: Ada, +18%"), then whether that side is the better one where
 * the bars are coloured by it. Of two rows or more, Other aside, whose distances are written in
 * one form (a share of a goal ranks with no plain difference); none when the two furthest read
 * alike, or no row lies on that side.
 */
function furthest(sides: readonly Sided[], side: 1 | -1, at: Furthest): string | undefined {
	const things = sides.flatMap((one) => {
		const far = farOf({ from: one.from, to: one.to, relative: at.relative }, at.says);
		return far === undefined || one.row.other === true ? [] : [{ ...one, ...far }];
	});
	const [first] = things;
	if (first === undefined || things.some((thing) => thing.form !== first.form)) return undefined;
	const top = topAsWritten(
		things,
		(thing) => thing.far,
		first.write,
		(thing) => thing.sign === side,
	);
	if (top === undefined) return undefined;
	const worth = at.worth ? worthSaid(side, at.says.measure) : "";
	return `${at.words}: ${top.row.label}, ${signed(side, top.write(top.far))}${worth}`;
}

/** "5 of 8": how many of some rows, as a summary counts them. */
const outOf = (some: number, all: number) => `${COUNT.text(some)} of ${COUNT.text(all)}`;

/**
 * What rows read against goals say: how many reached theirs, the furthest past and the furthest
 * short; for a limit to stay under, how many are within theirs, and the furthest over. The words
 * say which side is the better one, as the gap's colour does. Nothing where no row has both a
 * value and a goal.
 */
function goalSaid(rows: readonly BarRow[], at: Wording): (string | undefined)[] {
	const sides = rows.flatMap((row): Sided[] => {
		if (row.value === null || row.against === undefined) return [];
		const { sign } = gapOf(row.value, row.against, at);
		return [{ row, from: row.against, to: row.value, sign }];
	});
	const limit = at.measure.better === "down";
	const met = sides.filter(({ sign }) => (limit ? sign <= 0 : sign >= 0)).length;
	const how = { says: at, relative: true, worth: false };
	if (!limit) {
		const reached = `${outOf(met, sides.length)} reached ${said(at.againstLabel) ?? "their goal"}`;
		const past = furthest(sides, 1, { ...how, words: "Furthest past" });
		return [reached, past, furthest(sides, -1, { ...how, words: "Furthest short" })];
	}
	const within = `${outOf(met, sides.length)} ${met === 1 ? "is" : "are"} within ${said(at.againstLabel) ?? "their limit"}`;
	return [within, furthest(sides, 1, { ...how, words: "Furthest over" })];
}

/**
 * What rows read around a level say: how many are above it as written, and the furthest above
 * and below, each better or worse where the measure says which way is. Nothing where no row has
 * a value.
 */
function levelSaid(rows: readonly BarRow[], level: Reference, at: Wording) {
	const sides = rows.flatMap((row): Sided[] => {
		if (row.value === null) return [];
		const { sign } = differenceOf({ value: row.value, level: level.value }, at);
		return [{ row, from: level.value, to: row.value, sign }];
	});
	if (sides.length === 0) return [];
	const above = sides.filter(({ sign }) => sign > 0).length;
	const how = { says: at, relative: false, worth: true };
	return [
		`${outOf(above, sides.length)} ${above === 1 ? "is" : "are"} above ${levelNamed(level, at.measure)}`,
		furthest(sides, 1, { ...how, words: "Furthest above" }),
		furthest(sides, -1, { ...how, words: "Furthest below" }),
	];
}

/**
 * What the chart says of how its rows stand: around a level, or against their goals; else, and
 * where no row has a goal, the highest.
 */
function standingSaid(rows: readonly BarRow[], at: Wording): (string | undefined)[] {
	if (at.against.kind === "level") return levelSaid(rows, at.against.level, at);
	const goals = rows.some((row) => row.value !== null && row.against !== undefined);
	return at.against.kind === "goal" && goals ? goalSaid(rows, at) : [highestOf(rows, at.measure)];
}

/** The chart in words: what it is of, how many rows, how they stand, what is in focus, what has no value. */
export function describeBars(rows: readonly BarRow[], at: Wording & { shown: number }): string {
	const focused =
		at.focus === undefined ? [] : rows.filter((row) => inFocus(row, at.focus)).map((r) => r.label);
	return summary(
		[`Bar chart of ${at.measure.label}`, shownOf(rows.length, at.shown, "row")],
		[
			...standingSaid(rows, at),
			focusSaid(focused),
			noValue(rows.filter((row) => row.value === null).length, "row"),
		],
	);
}

/**
 * What is named under the chart, so a mark on a bar is never one with no name: the line on each
 * bar, or the band behind it. Nothing where no row has one, where it was given no name, or
 * where the bars are read around a level, which the picture names itself.
 */
export function footnoteOf(
	rows: readonly BarRow[],
	at: Pick<Wording, "against" | "againstLabel"> & { env: Env },
): string | undefined {
	const label = at.againstLabel;
	if (label === undefined || at.against.kind === "level") return undefined;
	if (!rows.some((row) => row.against !== undefined)) return undefined;
	const words = wordsOf(at.env);
	return at.against.kind === "goal" && at.against.band
		? words.bars.band(label)
		: words.against(label);
}
