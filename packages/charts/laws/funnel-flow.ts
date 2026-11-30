import { Big } from "big.js";
import type { FunnelStep, Value } from "../src/index";
import { percentRead, worthFor, worthsIn } from "./scene-reads";

// What must be true of the flow through a funnel, judged from the steps as they were given and
// the flow the chart worked out from them, never with the chart's own cleaning or arithmetic.
// A step's value is a gap when it is missing, not a finite number, or below zero: a count of
// people cannot be. A percent is read as a reader reads it, to a tenth of a percent, and a value
// by the measure's own writer. The steps the laws draw from are in `funnel-cases.ts`.

/** The flow as the chart works it out: each step's rate, share of the first, and the leak. */
export type Flow = {
	share: readonly (number | null)[];
	rate: readonly (number | null)[];
	leak: number | null;
};

/** A step's value when it is one a count of people can be; null for a gap. */
export const countOf = (step: FunnelStep<Value> | undefined): number | null => {
	const value = step?.value ?? null;
	return value !== null && Number.isFinite(value) && value >= 0 ? value : null;
};

// The reference calculation uses the decimal numbers supplied to the chart. Keep
// more places than a subnormal double so tiny rates survive conversion to Number.
const Decimal = Big();
Decimal.DP = 400;

export function decimalRate(part: number, whole: number): number {
	if (whole === 0 || (Number.isSafeInteger(part) && Number.isSafeInteger(whole)))
		return part / whole;
	return Decimal(part).div(whole).toNumber();
}

/** Whether a part over a whole, both above zero, fits in a float. */
const fits = (part: number, whole: number) => Number.isFinite(decimalRate(part, whole));

/** Whether two numbers are the same but for rounding. */
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b));

/** The least a value, rate or share may be and keep the digits to be compared with a product. */
const SHARP = 1e-290;

/**
 * The least float that holds every digit of its shortest text: below it a value is read by
 * digits its float is far from ("5e-324" for 4.94e-324), and a rate a reader works out from
 * them is not the floats' quotient.
 */
const NORMAL = 2 ** -1022;

/** How a measure writes a value: the host's own writer, data the law is given. */
type Writes = (value: number) => string;

/**
 * Whether fewer went on than came in, as the numbers read: a rate written as 100% is no drop,
 * and nor is a step whose value reads as the step's before it ($0.002 after $0.004, each "$0").
 */
const drops = (kept: number, came: number, rate: number, writes: Writes) =>
	kept < came && percentRead(rate) !== percentRead(1) && writes(kept) !== writes(came);

/** How many steps from the first have values all above zero, each a share of the first that fits. */
function reached(steps: readonly FunnelStep<Value>[]): number {
	const head = countOf(steps[0]);
	const stops = steps.findIndex((step) => {
		const value = countOf(step);
		return value === null || head === null || value <= 0 || !fits(value, head);
	});
	return stops === -1 ? steps.length : stops;
}

/**
 * For each step reached from the first by values all above zero, whether its share is the
 * product of the rates up to it: what went on from each step to the next, multiplied, is the
 * share of the first that got that far. A rate or share not known is not a product: false.
 */
export function chained(steps: readonly FunnelStep<Value>[], flow: Flow): boolean[] {
	const out: boolean[] = [];
	let product = 1;
	for (const [i, step] of steps.slice(0, reached(steps)).entries()) {
		const rate = i === 0 ? 1 : (flow.rate[i] ?? null);
		const share = flow.share[i] ?? null;
		if (rate === null || share === null) return [...out, false];
		// A number too small for its digits cannot be multiplied back: the chain is judged so far.
		if (Math.min(countOf(step) ?? 0, rate, share) < SHARP) break;
		product *= rate;
		out.push(near(share, product));
	}
	return out;
}

/**
 * Every rate and share that is not the step's value read against its whole: for a step and a
 * whole both above zero (and each a float that holds its digits), the rate times the step
 * before, and the share times the first step, give the step's value back. Named "rate 3" or
 * "share 3", by the step's place.
 */
export function untied(steps: readonly FunnelStep<Value>[], flow: Flow): string[] {
	const head = countOf(steps[0]);
	return steps.flatMap((step, i) => {
		const value = countOf(step);
		const before = i === 0 ? null : countOf(steps[i - 1]);
		const off = (what: string, ratio: number | null, whole: number | null) =>
			value !== null &&
			whole !== null &&
			ratio !== null &&
			value >= NORMAL &&
			whole >= NORMAL &&
			ratio >= SHARP &&
			!near(ratio * whole, value)
				? [`${what} ${String(i)}`]
				: [];
		return [
			...off("rate", flow.rate[i] ?? null, before),
			...off("share", flow.share[i] ?? null, head),
		];
	});
}

/** Every rate and share that is below zero. */
export const negatives = (flow: Flow) =>
	[...flow.rate, ...flow.share].filter((r): r is number => r !== null && r < 0);

/** Every rate and share worked out at or across a gap: the gap's own, and the next step's rate. */
export const acrossGaps = (steps: readonly FunnelStep<Value>[], flow: Flow) =>
	steps.flatMap((step, i) =>
		countOf(step) === null
			? [flow.share[i] ?? null, flow.rate[i] ?? null, flow.rate[i + 1] ?? null]
			: [],
	);

/**
 * Every rate and share not known though both its values are above zero (and their ratio fits
 * in a float): the places of those steps.
 */
export function unknown(steps: readonly FunnelStep<Value>[], flow: Flow): number[] {
	const head = countOf(steps[0]);
	return steps.flatMap((step, i) => {
		const value = countOf(step);
		const before = i === 0 ? null : countOf(steps[i - 1]);
		const above = (whole: number | null) =>
			value !== null && whole !== null && value > 0 && whole > 0 && fits(value, whole);
		const rateLost = above(before) && (flow.rate[i] ?? null) === null;
		const shareLost = above(head) && (flow.share[i] ?? null) === null;
		return rateLost || shareLost ? [i] : [];
	});
}

/** Whether every rate of some counts can be known: every whole above zero, every ratio a float. */
const everyRate = (whole: readonly number[]) =>
	whole.slice(0, -1).every((c) => c > 0) &&
	whole.every((c, i) => i === 0 || fits(c, whole[i - 1] ?? 0));

/**
 * The step that lost the most, worked out here apart from the chart: the drop (as its numbers
 * read) that kept the least of the step before it. There is one exactly when there are two
 * rates or more, every step has a count, every step but the last is above zero (so every rate
 * is known), some step is a drop, and no other drop's rate reads as the lowest's: of two that
 * read alike, a reader could not tell which lost more. Null when there is none.
 */
export function lowestDrop(steps: readonly FunnelStep<Value>[], writes: Writes): number | null {
	const whole = steps.flatMap((step) => countOf(step) ?? []);
	if (steps.length < 3 || whole.length !== steps.length || !everyRate(whole)) return null;
	const rates = whole.flatMap((c, i) => {
		const came = whole[i - 1] ?? 0;
		const rate = decimalRate(c, came);
		return i > 0 && drops(c, came, rate, writes) ? [{ i, rate }] : [];
	});
	// With every denominator positive, only the last count can be zero. It loses more
	// than any positive continuation, even one whose quotient underflows.
	const complete = rates.find(({ i }) => whole[i] === 0);
	if (complete !== undefined) return complete.i;
	// All candidates now have positive counts, so a rate too small for a float is above nothing
	// and reads as one. Those written alike read alike.
	const read = (rate: number) => percentRead(rate === 0 ? Number.MIN_VALUE : rate);
	const least = Math.min(...rates.map((r) => r.rate));
	const lows = rates.filter((r) => read(r.rate) === read(least));
	return lows.length === 1 ? (lows[0]?.i ?? null) : null;
}

/**
 * Every way a summary names the largest drop other than the law's `owed`: a drop named where
 * none is owed, or the one owed not named alone, "Largest drop: Visited to Trial, ".
 */
export function dropMisnamed(
	summary: string,
	steps: readonly FunnelStep<Value>[],
	owed: number | null,
) {
	const count = summary.split("Largest drop: ").length - 1;
	if (owed === null) return count === 0 ? [] : [summary];
	const said = `Largest drop: ${String(steps[owed - 1]?.label)} to ${String(steps[owed]?.label)}, `;
	return count === 1 && summary.includes(said) ? [] : [`${summary} (owed: ${said})`];
}

/**
 * What a summary says of its largest drop's worth other than it owes: a drop is a loss, so it
 * is worse where more is better and better where fewer is; nothing is said where no drop is
 * owed, or where the measure has no better way.
 */
export function dropWorthOff(
	summary: string,
	owed: number | null,
	better: "up" | "down" | undefined,
): string[] {
	const due = owed === null ? [] : [worthFor(-1, better)].filter((worth) => worth !== "");
	return JSON.stringify(worthsIn(summary)) === JSON.stringify(due) ? [] : [summary];
}
