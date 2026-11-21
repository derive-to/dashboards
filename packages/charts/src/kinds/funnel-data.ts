import { drawable, finiteOrNone, writtenOf } from "../data/clean";
import { orderAsWritten, type Percent, said, topAsWritten } from "../data/format";
import type { Named } from "../data/rows";
import type { Measure, Value, ValueIn } from "../data/types";

// How a funnel's people flow from step to step, as numbers before any of it is drawn: what each
// step is read against (the step before it and the first), and which step loses the most. A step
// with no value breaks the chain: no rate is worked out across it, so no rate is ever a guess.

/** A step of a funnel: how many reached it. */
export type FunnelStep<V extends ValueIn = Value> = Named & {
	value: V;
	/**
	 * The value as the host writes it, when it has its own text for it (an exact amount keeps
	 * every digit a float would lose); the measure's text when left out.
	 */
	text?: string;
};

/** A step's value as it is written: the host's own text for it, else the measure's. */
export const stepText = (step: FunnelStep, measure: Measure) =>
	said(step.text) ?? (step.value === null ? "" : measure.text(step.value));

/** The flow through the steps, step for step. */
export type FunnelFlow = {
	/** Each step's previous value, null for the first and next to a step with none. */
	before: readonly Value[];
	/** Each step's value as a share of the first step's. */
	share: readonly Value[];
	/** Each step's value as a share of the step before's: the share that went on. */
	rate: readonly Value[];
	/**
	 * The step that lost the most, when every rate is known, there are two or more, and one is a
	 * drop as its numbers read.
	 */
	leak: number | null;
};

/** What a funnel's drops are judged by, as its numbers read: its measure, and its percent writer. */
export type Says = { measure: Measure; percent: Percent };

/**
 * The steps as they can be drawn. A value that is not finite is missing. So is a negative one:
 * a count of people cannot be below zero, so it is a fault upstream, not a number to draw or say.
 * A value given as decimal text is written with every digit.
 */
export const cleaned = (steps: readonly FunnelStep<ValueIn>[], measure: Measure): FunnelStep[] =>
	steps.map((step, i) => {
		const value = drawable(step.value, "steps[#].value", i);
		const drawn = value !== null && value >= 0 ? value : null;
		const text = drawn === null ? undefined : (step.text ?? writtenOf(step.value, measure));
		return { ...step, value: drawn, ...(text === undefined ? {} : { text }) };
	});

/**
 * A share of a whole, null when either is missing or the whole is not above zero, and when a
 * whole too small for a float makes the share too large for one.
 */
function ratio(part: Value, whole: Value | undefined): Value {
	if (part === null || whole === undefined || whole === null || whole <= 0) return null;
	const quotient = part / whole;
	// Preserve positivity for the percent writer even below the smallest positive float.
	return quotient === 0 && part > 0 ? Number.MIN_VALUE : finiteOrNone(quotient);
}

/**
 * The step that lost the most: the lowest rate, when it is written below 100% and the step's
 * value reads below the step's before it. A step is a drop only when fewer went on than came in
 * as its numbers read, so a funnel that only grew, lost too few to show, or whose steps read
 * alike ($0.004 then $0.002, each "$0") has none. It is marked only when every rate is known: a
 * rate not known could be the lower, and one rate alone is not the largest of anything. Two
 * lowest rates that read alike mark none: a reader could not tell which lost more.
 */
function leakOf(values: readonly Value[], rate: readonly Value[], at: Says): number | null {
	const { measure, percent } = at;
	if (rate.slice(1).includes(null)) return null;
	const known = rate.flatMap((r, i) => (r === null ? [] : [{ r, i }]));
	const fell = (i: number) =>
		orderAsWritten(values[i] ?? Number.NaN, values[i - 1] ?? Number.NaN, measure.text) < 0;
	// The largest loss is the lowest rate that is a drop: the top of the rates turned below zero,
	// as written, among the steps that lost something.
	const lowest = topAsWritten(
		known,
		({ r }) => -r,
		(turned) => percent(-turned),
		({ r, i }) => orderAsWritten(r, 1, percent) < 0 && fell(i),
	);
	return lowest?.i ?? null;
}

/**
 * The flow through steps given as values in order, its drops judged as the numbers read by the
 * funnel's words (its measure and its percent writer).
 */
export function flowOf(values: readonly Value[], at: Says): FunnelFlow {
	const first = values[0] ?? null;
	const before = values.map((_v, i) => (i === 0 ? null : (values[i - 1] ?? null)));
	const rate = values.map((v, i) => ratio(v, before[i]));
	const share = values.map((v) => ratio(v, first));
	return { before, share, rate, leak: leakOf(values, rate, at) };
}

/** Which way a rate went, as its percent reads: down when fewer went on, none at 100%. */
export const rateWay = (rate: number, percent: Percent) => orderAsWritten(rate, 1, percent);
