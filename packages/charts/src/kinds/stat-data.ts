import { isRunning, isStarting } from "@derive-to/dashboards-core";
import { type Checked, cleanTable, drawable, isGiven, writtenOf } from "../data/clean";
import {
	arrowed,
	arrowOf,
	changeWritten,
	movedAsWritten,
	type Percent,
	said,
} from "../data/format";
import type { Measure, TimeTable, Value, ValueIn } from "../data/types";
import type { StatOptions } from "./stat";

// A stat's data before any of it is drawn: its number and what it is read against, cleaned; the
// change between the two; and its course over the periods that are whole.

/** The stat as it can be drawn: a number that is not finite is none. */
export type Stat = {
	title: string;
	measure: Measure;
	value: Value;
	/** The number as it is written, and its short form for a tile too narrow for it; nothing when there is none. */
	text: string | undefined;
	short: string | undefined;
	change: Change | undefined;
};

/**
 * The change from what the number is read against: which way it went as the two are written,
 * how far (nothing when that cannot be said: a share with no way to write points, a change
 * from zero), the difference itself, and the name of what it is read against.
 */
export type Change = {
	way: "up" | "down" | "flat";
	/** The way it went as it is written: above zero up, below it down, zero for none. What its colour goes by. */
	sign: number;
	amount: string | undefined;
	by: number;
	against: string;
};

/** What a stat is given: its options, but for where its course's colour comes from. */
export type Given = Omit<StatOptions, "slot">;

/**
 * The arrow a change is said with, so its colour is never its only sign. A stat's change is a
 * line of its own, so no change has an arrow too (the stat's own): beside a mark it has none.
 */
const ARROW = { up: arrowOf(1), down: arrowOf(-1), flat: "→" };

/**
 * The change from what the number is read against; nothing when either is missing. How far it
 * moved is the percent of what it is read against (which nothing can be a percent of when
 * that is zero or below), and it is flat when the two numbers read alike or that percent reads as
 * none; a share's change is written and read by the shared rule.
 */
function changeOf(value: Value, given: Given, percent: Percent): Change | undefined {
	const against = drawable(given.against ?? null, "against");
	if (value === null || against === null) return undefined;
	const written = changeWritten({ from: against, to: value }, given.measure, {
		points: given.points,
		own: () => {
			// A percent of nothing, or of a loss, says nothing true: from −$50 to −$100 is not "down 100%".
			const text = against > 0 ? percent(Math.abs((value - against) / against)) : undefined;
			const moved = movedAsWritten(against, value, given.measure.text);
			return { text, sign: text === percent(0) ? 0 : moved };
		},
	});
	const flat = written.sign === 0;
	const way = written.sign > 0 ? "up" : "down";
	return {
		way: flat ? "flat" : way,
		sign: written.sign,
		// A change that reads as none says so by its arrow alone: no amount is written under it.
		amount: flat ? undefined : written.text,
		by: flat ? 0 : value - against,
		against: given.againstLabel ?? given.measure.text(against),
	};
}

/** The stat cleaned, with its change worked out. */
export function statOf(given: Given, percent: Percent): Stat {
	const value = drawable(given.value, "value");
	return {
		title: given.title,
		measure: given.measure,
		value,
		text:
			value === null
				? undefined
				: (said(given.text) ?? writtenOf(given.value, given.measure) ?? given.measure.text(value)),
		short: value === null ? undefined : given.measure.tick(value),
		change: changeOf(value, given, percent),
	};
}

/** The change as it is written under the number: its arrow and how far, then what it is against. */
export function changeParts(change: Change, versus: (what: string) => string) {
	const head =
		change.amount === undefined ? ARROW[change.way] : arrowed(change.sign, change.amount);
	return { head, tail: ` ${versus(change.against)}` };
}

/**
 * The stat's course: its first series over its whole periods. A stat has no room to say that
 * a point is unfinished, so a period still running, or one the data starts part of the way
 * into, is left out; and it is one line, the comparison period being said in the change.
 */
export function settled(given: Checked<TimeTable<ValueIn> | undefined>): TimeTable | undefined {
	if (!isGiven(given)) return undefined;
	const table = cleanTable(given);
	const { buckets } = table.x;
	const from = isStarting(buckets[0]) ? 1 : 0;
	const to = buckets.length - (buckets.length > from && isRunning(buckets.at(-1)) ? 1 : 0);
	// Everything given place for place is cut with the buckets: the host's names for them, and
	// its own words for the values.
	const { titles } = table.x;
	return {
		x: {
			...table.x,
			buckets: buckets.slice(from, to),
			...(titles === undefined ? {} : { titles: titles.slice(from, to) }),
		},
		series: table.series.slice(0, 1).map(({ previous: _previous, texts, ...s }) => ({
			...s,
			values: s.values.slice(from, to),
			...(texts === undefined ? {} : { texts: texts.slice(from, to) }),
		})),
	};
}
