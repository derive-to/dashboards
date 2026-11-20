import type { Messages } from "@derive-to/dashboards-react";

// What a tile says under its chart, in one place: what the chart draws that is more than one
// series (a bar that adds up a split's parts), then what it does not draw. Both sentences come
// from one description of the plan (`Told`), so a part is never said to be left out of a bar
// it is inside.

/** How many of the things a note lists it names; the rest it counts. */
const NAMED = 3;

/** Names the first few of a list and counts the rest, the count always last. */
export function namedFew(labels: readonly string[], messages: Pick<Messages, "moreRows">) {
	if (labels.length <= NAMED) return [...labels];
	return [...labels.slice(0, NAMED), messages.moreRows(labels.length - NAMED)];
}

/** A list in a sentence: "low", "low and high", "low, high and Other". */
const listed = (labels: readonly string[]) =>
	labels.length < 2 ? labels.join("") : `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;

/** Under a bar tile that sums a split, in English: what each bar adds up. */
const englishSummed = (parts: readonly string[]) =>
	`Each bar adds up ${listed(parts)}. Show it as a table to see each.`;

/** Under a bar tile that sums a split: what each bar adds up, in the host's words when it gives them. */
export const summedNote = (
	parts: readonly string[],
	messages: Pick<Messages, "moreRows" | "chartSummed">,
) => (messages.chartSummed ?? englishSummed)(namedFew(parts, messages));

/** What a plan tells under its chart: the parts each bar adds up, and what is not drawn. */
export type Told = { summed: readonly string[]; notDrawn: readonly string[] };

/** The note under a chart, from what its plan tells; empty when everything is drawn as one series. */
export function noteOf(
	told: Told,
	messages: Pick<Messages, "moreRows" | "notDrawn" | "chartSummed">,
): string {
	return [
		...(told.summed.length > 0 ? [summedNote(told.summed, messages)] : []),
		...(told.notDrawn.length > 0 ? [messages.notDrawn(told.notDrawn)] : []),
	].join(" ");
}
