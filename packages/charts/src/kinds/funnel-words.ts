import { keyOf } from "../data/rows";
import { wordsOf } from "../data/words";
import { noValue, shownOf, summary, worthSaid } from "../describe";
import type { HoverStop, SceneNode } from "../scene/types";
import { type FunnelFlow, type FunnelStep, type Says, stepText } from "./funnel-data";
import { colorOf, type FunnelAt } from "./funnel-marks";
import { rowStop } from "./row-chart";

// What a funnel says: the summary for a reader who cannot see it, and what a pointer finds on a
// row. The summary speaks of every step, drawn or not, from the same numbers as the picture.

/** What a pointer finds on a row: its value, read against the first step and the one before. */
export function stopOf(
	step: FunnelStep,
	slot: number,
	at: FunnelAt & { nodes: readonly SceneNode[] },
): HoverStop {
	const { layout, flow } = at;
	const words = wordsOf(at.env).funnel;
	const share = flow.share[slot] ?? null;
	const rate = flow.rate[slot] ?? null;
	const aside = [
		...(share === null || slot === 0 ? [] : [words.ofFirstStep(at.percent(share))]),
		...(rate === null || slot === 1 ? [] : [words.ofStepBefore(at.percent(rate))]),
	].join(", ");
	const items =
		step.value === null
			? []
			: [
					{
						key: "value",
						label: at.measure.label,
						value: stepText(step, at.measure),
						color: colorOf(step, at),
						x: layout.x(step.value),
						y: layout.frame.middle(slot),
						...(aside === "" ? {} : { aside }),
					},
				];
	return rowStop(step.label, {
		frame: layout.frame,
		slot,
		key: keyOf(step),
		items,
		nodes: at.nodes,
		env: at.env,
	});
}

/** What a funnel's words are written with: what its drops are judged by (its measure and percent writer). */
export type Wording = Says;

/** What a funnel's summary speaks of: the steps as drawn, and the flow the chart worked out from them. */
export type Flowed = { steps: readonly FunnelStep[]; flow: FunnelFlow };

/** What the summary's sentences are written from: the words' writers and the flow worked out. */
type Told = Wording & { flow: FunnelFlow };

/**
 * How many of the first step reached the last, or why that is not known: a step with no value
 * at either end, or a first step of zero, of which no share can be taken.
 */
function overallOf(steps: readonly FunnelStep[], { flow, percent }: Told): string | undefined {
	const first = steps[0];
	const last = steps.at(-1);
	if (first === undefined || last === undefined || steps.length < 2) return undefined;
	const head = `Overall: ${first.label} to ${last.label}`;
	const overall = flow.share.at(-1) ?? null;
	if (overall !== null) return `${head}, ${percent(overall)} continue`;
	const why =
		first.value === null
			? `${first.label} has no value`
			: last.value === null
				? `${last.label} has no value`
				: `${first.label} is zero`;
	return `${head}, not known, as ${why}`;
}

/**
 * "Largest drop: Visited to Trial, 49.7% continue, which is worse"; nothing when no step
 * dropped. A drop is a loss, so it is said to be worse where more is better and better where
 * fewer is, as its colour says in the picture.
 */
function dropOf(
	steps: readonly FunnelStep[],
	{ flow, percent, measure }: Told,
): string | undefined {
	if (flow.leak === null) return undefined;
	const rate = flow.rate[flow.leak] ?? null;
	const from = steps[flow.leak - 1];
	const to = steps[flow.leak];
	if (rate === null || from === undefined || to === undefined) return undefined;
	const worth = worthSaid(-1, measure);
	return `Largest drop: ${from.label} to ${to.label}, ${percent(rate)} continue${worth}`;
}

/**
 * The funnel in words: how many steps, how many of the first reached the last, the drop, and
 * how many steps had no value (a step below zero among them: the funnel takes it as missing).
 * It is handed the flow the picture is drawn from, so the two cannot disagree.
 */
export function describeFunnel(data: Flowed, at: Wording & { shown: number }): string {
	const { steps } = data;
	const told = { ...at, flow: data.flow };
	return summary(
		[`Funnel of ${at.measure.label}`, shownOf(steps.length, at.shown, "step")],
		[
			overallOf(steps, told),
			dropOf(steps, told),
			noValue(steps.filter((step) => step.value === null).length, "step"),
		],
	);
}
