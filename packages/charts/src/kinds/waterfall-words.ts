import { orderAsWritten, topAsWritten } from "../data/format";
import { keyOf } from "../data/rows";
import type { Measure } from "../data/types";
import { wordsOf } from "../data/words";
import { noValue, shownOf, summary, worthSaid } from "../describe";
import type { HoverStop, SceneNode } from "../scene/types";
import { rowStop } from "./row-chart";
import { labelOf, type Says, signedOrEnds, type WaterfallRow } from "./waterfall-data";
import { colorOf, type WaterfallAt } from "./waterfall-marks";

// What a waterfall says: the summary for a reader who cannot see it, and what a pointer finds on
// a row. The summary speaks of every step, drawn or not, and says only what the numbers hold:
// where the changes do not add up to the totals, it says what they add up to as well.

/**
 * What a pointer finds on a row: the step's value, and after a change the running total it
 * leaves; a total's value is the running total, said once.
 */
export function stopOf(
	row: WaterfallRow,
	slot: number,
	at: WaterfallAt & { nodes: readonly SceneNode[] },
): HoverStop {
	const { frame, measure } = at;
	const { leg } = row;
	const items = leg.known
		? [
				{
					key: "value",
					label: measure.label,
					value: labelOf(leg, at),
					color: colorOf(row, at),
					x: at.x(leg.to),
					y: frame.middle(slot),
					...(leg.total
						? {}
						: { aside: wordsOf(at.env).waterfall.runningTotal(measure.text(leg.to)) }),
				},
			]
		: [];
	return rowStop(row.label, { frame, slot, key: keyOf(row), items, nodes: at.nodes, env: at.env });
}

/** What a waterfall's words are written with: what its changes are written by (`Says`). */
export type Wording = Says;

/** A change with a value: its name, the running totals it runs between, and the change. */
type Known = { label: string; from: number; to: number; change: number };

/** How the summary writes a change: "+$3,100", or a share's "40% to 46%" when not in points. */
const inWords = (leg: Omit<Known, "label">, wording: Wording) => signedOrEnds(leg, wording, " to ");

/**
 * The largest change one way: of the rises, or of the falls, as written, so a change written as
 * zero is neither; none when the largest two of that way read alike.
 */
const largest = (changes: readonly Known[], way: 1 | -1, wording: Wording): Known | undefined =>
	topAsWritten(
		changes,
		(c) => c.change * way,
		(v) => wording.measure.text(v * way),
		(c) => inWords(c, wording).sign === way,
	);

/** Where the net change runs from and to, and how each end is said. */
type Ends = { start: number; end: number; from: string; to: string };

/** Where the net change runs from and to, and how each end is said; nothing with one step. */
function endsOf(rows: readonly WaterfallRow[], measure: Measure): Ends | null {
	const first = rows[0];
	const last = rows.at(-1);
	if (first === undefined || last === undefined || rows.length < 2) return null;
	const start = first.leg.total ? first.leg.to : 0;
	const end = last.leg.to;
	const from = first.leg.total ? `${first.label} ${measure.text(start)}` : "zero";
	const to = `${last.leg.total && last.leg.known ? `${last.label} ` : ""}${measure.text(end)}`;
	return { start, end, from, to };
}

/**
 * "Net change: Start $100,000 to End $115,000, +$15,000, which is better": the two ends, the
 * change between them, and whether it went the better way when the measure has one. Two ends
 * that read alike are said to be no change. Two that read apart with a change between them that
 * reads as none ($0 to $0.01, a fifth of a cent apart) are said by the ends alone, so the ends
 * and the amount never disagree. A share's net change is in points when the host says how, else
 * its two ends say it alone.
 */
function netSaid(ends: Ends, wording: Wording, amounts: boolean): string {
	const { start, end } = ends;
	const head = `Net change: ${ends.from} to ${ends.to}`;
	if (orderAsWritten(end, start, wording.measure.text) === 0) return `${head}, no change`;
	const written = inWords({ from: start, to: end, change: end - start }, wording);
	const amount = amounts && written.sign !== 0 ? `, ${written.text}` : "";
	return `${head}${amount}${worthSaid(written.sign, wording.measure)}`;
}

/**
 * The net change, and what the changes add up to when that differs. It is said between two
 * steps or more, whenever some step has a value: a waterfall that ends where it began says so,
 * and one whose opening total has no value says its net change is not known (its start is not
 * zero). Nothing when no step has a value: the summary says they had none.
 */
function netOf(rows: readonly WaterfallRow[], changes: readonly Known[], wording: Wording) {
	const { measure, points } = wording;
	const ends = endsOf(rows, measure);
	const opening = rows[0];
	if (ends === null || opening === undefined || !rows.some((row) => row.leg.known)) return [];
	if (opening.leg.total && !opening.leg.known)
		return [`Net change: not known, as ${opening.label} has no value`];
	const { start, end } = ends;
	const sum = changes.reduce((all, c) => all + c.change, 0);
	// A total that disagrees with the sum is drawn as given; the words say what the changes make.
	// They disagree only as written: a sum that reads as the end is the end, to the reader.
	const differs = changes.length > 0 && measure.text(start + sum) !== measure.text(end);
	// A share's change with no points to write it in has no amount to say: the net change is said
	// by its two ends alone, and the sum of the changes not at all (two values would read as a
	// range, the second a running total the data never reaches).
	const amounts = measure.share !== true || points !== undefined;
	const summed = inWords({ from: start, to: start + sum, change: sum }, wording).text;
	return [
		netSaid(ends, wording, amounts),
		...(differs && amounts ? [`Sum of the changes: ${summed}`] : []),
	];
}

/**
 * The waterfall in words: where it starts and ends, the net change, the largest each way (each
 * change with whether it went the better way, as its colour says), and how many steps had no
 * value.
 */
export function describeWaterfall(
	rows: readonly WaterfallRow[],
	at: Wording & { shown: number },
): string {
	const changes = rows.flatMap(({ label, leg }) =>
		leg.total || !leg.known ? [] : [{ label, from: leg.from, to: leg.to, change: leg.change }],
	);
	// Each change is said with whether it went the better way, as its colour says.
	const told = (word: string, change: Known | undefined): string[] => {
		if (change === undefined) return [];
		const { text, sign } = inWords(change, at);
		return [`${word}: ${change.label}, ${text}${worthSaid(sign, at.measure)}`];
	};
	return summary(
		[`Waterfall of ${at.measure.label}`, shownOf(rows.length, at.shown, "step")],
		[
			...netOf(rows, changes, at),
			...told("Largest rise", largest(changes, 1, at)),
			...told("Largest fall", largest(changes, -1, at)),
			noValue(rows.filter((row) => !row.leg.known).length, "step"),
		],
	);
}
