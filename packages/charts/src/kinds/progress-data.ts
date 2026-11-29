import { digitsOf, drawable } from "../data/clean";
import type { Reading } from "../data/digits";
import { orderAsWritten } from "../data/format";
import type { Measure, ValueIn } from "../data/types";

// A progress ring's data before any of it is drawn: one value and the goal it fills toward, each
// read as a reader reads it, and how much of the goal is reached. A ring has something to fill
// only where the value is none below zero, the goal is above it, and the measure adds up: an
// average or a rate fills toward nothing.

/** A value and the goal it is read against, as a host gives them: each a number, decimal text, or null. */
export type Progress<V extends ValueIn = ValueIn> = { value: V; goal: V };

/** A value and its goal as read: each with its digits when it came as decimal text, or none. */
export type Read = { value: Reading | undefined; goal: Reading | undefined };

/** One of the two as read, at its own path. */
function readOf(given: ValueIn | undefined, field: string): Reading | undefined {
	const value = drawable(given, field);
	return value === null ? undefined : { value, digits: digitsOf(given) };
}

/** The value and its goal read: none for null or a number that is not one, anything else refused at its path. */
export const cleaned = (given: Progress): Read => ({
	value: readOf(given.value, "value"),
	goal: readOf(given.goal, "goal"),
});

/** A value and a goal a ring can show: both there, the goal above zero and the value not below it. */
export type Filled = { value: Reading; goal: Reading; share: number };

/**
 * What a ring shows: the value's share of its goal, which may be past the whole. None where
 * there is no value or no goal, the goal is zero or less, the value is below zero, or the
 * measure does not add up.
 */
export function filledOf(read: Read, measure: Pick<Measure, "additive">): Filled | undefined {
	const { value, goal } = read;
	if (value === undefined || goal === undefined || measure.additive === false) return undefined;
	if (!(goal.value > 0) || value.value < 0) return undefined;
	const share = value.value / goal.value;
	return Number.isFinite(share) ? { value, goal, share } : undefined;
}

/**
 * Whether a value is over a goal its measure says is a limit: the measure is better lower, and
 * the value reads above the goal as the two are written, so a value that reads as the goal is
 * never called over it.
 */
export const overLimit = (filled: Filled, measure: Pick<Measure, "better" | "text">) =>
	measure.better === "down" &&
	orderAsWritten(filled.value.value, filled.goal.value, measure.text) > 0;
