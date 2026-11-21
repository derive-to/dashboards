import { drawable } from "../data/clean";
import { changeWritten, type Points, signAsWritten, signed, type Written } from "../data/format";
import type { Named } from "../data/rows";
import type { Measure, Value, ValueIn } from "../data/types";

// The running total down a waterfall, worked out before anything is drawn. A total sets the
// running total to its own value, so the data's word is trusted over the sum; a change moves it.
// A step with no value (or one that is not finite) changes nothing and has no bar.

/** A step of a waterfall: a total, or a change to the running total (the default). */
export type WaterfallStep<V extends ValueIn = Value> = Named & {
	value: V;
	kind?: "total" | "change";
};

/**
 * A step's leg of the walk: the running total it starts from and the one it ends at (a total
 * starts from zero), whether it is a total, the change it makes as given (its sign is the step's
 * own, whatever the sum rounds to), and whether it has a value at all.
 */
export type Leg = { from: number; to: number; total: boolean; change: number; known: boolean };

/** What a change is written by: its measure, and the host's way of writing points for a share. */
export type Says = { measure: Measure; points: Points | undefined };

/** A step with its leg worked out. */
export type WaterfallRow = WaterfallStep & { leg: Leg };

/** The steps with every value that cannot be drawn taken as missing. */
export const cleaned = (steps: readonly WaterfallStep<ValueIn>[]): WaterfallStep[] =>
	steps.map((s, i) => ({ ...s, value: drawable(s.value, "steps[#].value", i) }));

/** Each step with its leg, walking the running total from zero. */
export function walked(steps: readonly WaterfallStep[]): WaterfallRow[] {
	const rows: WaterfallRow[] = [];
	for (const step of steps) {
		const running = rows.at(-1)?.leg.to ?? 0;
		const total = step.kind === "total";
		const value = step.value;
		const leg =
			value === null
				? { from: running, to: running, total, change: 0, known: false }
				: total
					? { from: 0, to: value, total, change: value, known: true }
					: { from: running, to: running + value, total, change: value, known: true };
		rows.push({ ...step, leg });
	}
	return rows;
}

/**
 * A change as the waterfall writes it, by the shared rule (`changeWritten`) over the running
 * totals it runs between, which says how far it went and which way: this adds the sign,
 * "+$12,400", "−$3,100", "+6 pts" (none when it reads as none: a refund of a third of a cent,
 * written "$0", is no change, and nor is a change in points whose two running totals read
 * alike), or, for a share with no points writer, writes its two values ("40% → 46%", `join`
 * between them), never a percent: 40% to 46% is not "+6%". A change that is not a share is the
 * measure's text of its size, and went the way its own sign reads as written, whatever the sum
 * rounds to. Its text is always written, so it is a `Written` with a text.
 */
export function signedOrEnds(
	leg: Pick<Leg, "from" | "to" | "change">,
	says: Says,
	join = " → ",
): Written & { text: string } {
	const { measure, points } = says;
	const written = changeWritten(leg, measure, {
		points,
		own: () => ({
			text: measure.text(Math.abs(leg.change)),
			sign: signAsWritten(leg.change, measure.text),
		}),
	});
	const text =
		written.text === undefined
			? `${measure.text(leg.from)}${join}${measure.text(leg.to)}`
			: signed(written.sign, written.text);
	return { text, sign: written.sign };
}

/** How a step's bar is labelled: a total as its value, a change as it is written; nothing for none. */
export const labelOf = (leg: Leg, says: Says): string => {
	if (!leg.known) return "";
	return leg.total ? says.measure.text(leg.to) : signedOrEnds(leg, says).text;
};
