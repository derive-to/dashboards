import type { Measure } from "../data/types";

// The running total down a waterfall, worked out before anything is drawn. A total sets the
// running total to its own value, so the data's word is trusted over the sum; a change moves it.
// The summary says only what the numbers hold: where the changes do not add up to the totals,
// it says what they add up to instead of a net change they do not make.

export type WaterfallStep = { label: string; value: number; kind?: "total" | "change" };

/** A step's bar: where it starts and where its data end is, and whether it is a total. */
export type Span = { from: number; to: number; total: boolean };

/** Each step's bar, walking the running total from zero. */
export function spansOf(steps: readonly WaterfallStep[]): Span[] {
	const spans: Span[] = [];
	for (const step of steps) {
		const running = spans.at(-1)?.to ?? 0;
		spans.push(
			step.kind === "total"
				? { from: 0, to: step.value, total: true }
				: { from: running, to: running + step.value, total: false },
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

/** The largest change one way: rises above zero or falls below it; the first of equals. */
const largest = (steps: readonly WaterfallStep[], way: 1 | -1): WaterfallStep | undefined =>
	steps
		.filter((s) => s.kind !== "total" && Math.sign(s.value) === way)
		.toSorted((a, b) => (b.value - a.value) * way)[0];

/** Whether two sums are the same but for the error of adding in floating point. */
const same = (a: number, b: number) =>
	Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** The waterfall in words: where it starts and ends, the net change, and the largest each way. */
export function summaryOf(
	steps: readonly WaterfallStep[],
	spans: readonly Span[],
	measure: Measure,
) {
	const head = `Waterfall of ${measure.label}, ${String(steps.length)} steps.`;
	const first = steps[0];
	const last = spans.at(-1);
	if (first === undefined || last === undefined) return head;
	const opens = first.kind === "total";
	const start = opens ? first.value : 0;
	const end = last.to;
	const closes = steps.at(-1)?.kind === "total" ? `${steps.at(-1)?.label ?? ""} ` : "";
	const changes = steps.filter((s) => s.kind !== "total").reduce((sum, s) => sum + s.value, 0);
	const from = opens ? `${first.label} ${measure.text(start)}` : "zero";
	const net = ` From ${from} to ${closes}${measure.text(end)}, a net change of ${signedOf(end - start, measure)}.`;
	// A total that disagrees with the sum is drawn as given; the words say what the changes make.
	const sums = same(start + changes, end)
		? ""
		: ` The changes shown add up to ${signedOf(changes, measure)}.`;
	const told = (word: string, step: WaterfallStep | undefined) =>
		step === undefined ? "" : ` Largest ${word}: ${step.label}, ${signedOf(step.value, measure)}.`;
	return `${head}${net}${sums}${told("rise", largest(steps, 1))}${told("fall", largest(steps, -1))}`;
}
