import { drawable } from "../data/clean";
import type { Measure } from "../data/types";

// The running total down a waterfall, worked out before anything is drawn. A total sets the
// running total to its own value, so the data's word is trusted over the sum; a change moves it.
// A step with no value (or one that is not finite) changes nothing and has no bar. The summary
// says only what the numbers hold: where the changes do not add up to the totals, it says what
// they add up to instead of a net change they do not make.

export type WaterfallStep = { label: string; value: number | null; kind?: "total" | "change" };

/**
 * A step's bar: where it starts and where its data end is, whether it is a total, the change
 * it makes as given (its sign is the step's own, whatever the sum rounds to), and whether it
 * has a value at all.
 */
export type Span = { from: number; to: number; total: boolean; change: number; known: boolean };

/** The steps with every value that cannot be drawn taken as missing. */
export const cleanSteps = (steps: readonly WaterfallStep[]): WaterfallStep[] =>
	steps.map((s) => ({ ...s, value: drawable(s.value) }));

/** Each step's bar, walking the running total from zero. */
export function spansOf(steps: readonly WaterfallStep[]): Span[] {
	const spans: Span[] = [];
	for (const step of steps) {
		const running = spans.at(-1)?.to ?? 0;
		const total = step.kind === "total";
		const value = step.value;
		if (value === null) spans.push({ from: running, to: running, total, change: 0, known: false });
		else
			spans.push(
				total
					? { from: 0, to: value, total, change: value, known: true }
					: { from: running, to: running + value, total, change: value, known: true },
			);
	}
	return spans;
}

/** A change with its sign, "+$12,400" or "−$3,100", with a true minus sign. */
export function signedOf(change: number, measure: Measure): string {
	const size = measure.text(Math.abs(change));
	if (change > 0) return `+${size}`;
	return change < 0 ? `−${size}` : size;
}

type Known = { label: string; value: number; kind?: "total" | "change" };

/** The largest change one way: rises above zero or falls below it; the first of equals. */
const largest = (steps: readonly Known[], way: 1 | -1): Known | undefined =>
	steps
		.filter((s) => s.kind !== "total" && Math.sign(s.value) === way)
		.toSorted((a, b) => (b.value - a.value) * way)[0];

/** Whether two sums are the same but for the error of adding in floating point. */
const same = (a: number, b: number) =>
	Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** "Waterfall of MRR, 20 steps, 12 of 20 shown." */
function headOf(count: number, at: { measure: Measure; shown: number }): string {
	const all = String(count);
	const shown = at.shown < count ? `, ${String(at.shown)} of ${all} shown` : "";
	return `Waterfall of ${at.measure.label}, ${all} steps${shown}.`;
}

/** What a total says: its name and value, when it has a value. */
const totalOf = (step: WaterfallStep | undefined) =>
	step?.kind === "total" && step.value !== null
		? { label: step.label, value: step.value }
		: undefined;

/**
 * The waterfall in words: where it starts and ends, the net change, and the largest each way.
 * The words speak of every step, drawn or not. They are English for now; the words drawn on the
 * chart come from the host's `Words`.
 */
export function summaryOf(
	steps: readonly WaterfallStep[],
	spans: readonly Span[],
	at: { measure: Measure; shown: number },
) {
	const { measure } = at;
	const head = headOf(steps.length, at);
	const last = spans.at(-1);
	if (last === undefined) return head;
	const known = steps.flatMap((s) => (s.value === null ? [] : [{ ...s, value: s.value }]));
	const opening = totalOf(steps[0]);
	const closing = totalOf(steps.at(-1));
	const start = opening?.value ?? 0;
	const end = last.to;
	const changes = known.filter((s) => s.kind !== "total").reduce((sum, s) => sum + s.value, 0);
	const from = opening === undefined ? "zero" : `${opening.label} ${measure.text(start)}`;
	const to = `${closing === undefined ? "" : `${closing.label} `}${measure.text(end)}`;
	const net = ` From ${from} to ${to}, a net change of ${signedOf(end - start, measure)}.`;
	// A total that disagrees with the sum is drawn as given; the words say what the changes make.
	const sums = same(start + changes, end)
		? ""
		: ` The changes shown add up to ${signedOf(changes, measure)}.`;
	const told = (word: string, step: Known | undefined) =>
		step === undefined ? "" : ` Largest ${word}: ${step.label}, ${signedOf(step.value, measure)}.`;
	return `${head}${net}${sums}${told("rise", largest(known, 1))}${told("fall", largest(known, -1))}`;
}
