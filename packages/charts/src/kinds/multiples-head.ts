import type { Bucket, Env, Series } from "../data/types";
import { wordsOf } from "../data/words";
import type { SceneNode } from "../scene/types";
import { fitOrNone, wholeOf } from "../text/measure";
import { LINE, SPACE, TEXT } from "../theme";
import type { PanelPlace } from "./multiples-layout";
import { lastSaid } from "./time-stops";

// The head of a panel of small multiples: the series' name and its last value ("so far" while
// its period runs), or, asked for totals, all its values added up where they do add up, over the panel's plot. Where every panel's name fits beside its value they
// share one line, the name at the left and the value at the right. Where one does not, every
// panel's head takes two lines, the name over the value, so no name is cut while there is a
// line for it and the panels stay one size, their plots in line. A name wider than its whole
// panel is still cut.

/** The name cut to a width, when even its cut form fits there; none for an empty name. */
const nameIn = (label: string, width: number, env: Env) =>
	label === "" ? undefined : fitOrNone(label, { width, font: TEXT.name, measure: env.measure });

/** What a head is written for: the buckets its series run over, which say whether the last still runs. */
type Said = { env: Env; buckets: readonly Bucket[]; totals: boolean };

/** All of a series' values added up, as its measure writes one; none for a series with no value. */
function totalSaid({ measure, values }: Series): string | undefined {
	const held = values.filter((value) => value !== null);
	return held.length === 0 ? undefined : measure.text(held.reduce((sum, value) => sum + value, 0));
}

/**
 * The value a panel's head writes, and how wide it is: the series' last, or its total when that
 * is asked for and its values add up. None when it has no value.
 */
function headValue(series: Series, at: Said) {
	const text =
		at.totals && series.measure.additive !== false
			? totalSaid(series)
			: lastSaid(series, at.buckets, wordsOf(at.env)).value;
	return text === undefined ? undefined : { text, width: at.env.measure(text, TEXT.value) };
}

/** Whether a series' name fits whole beside its value in a head's width: as it must to share its line. */
function beside(series: Series, at: Said & { width: number }) {
	const value = headValue(series, at);
	if (value === undefined || series.label === "") return true;
	return at.env.measure(series.label, TEXT.name) + SPACE.names + value.width <= at.width;
}

/**
 * How many lines the panels' heads take, the narrowest head being `width` wide: one when every
 * series' name fits beside its value, else two. Every series is asked, drawn or not, so the
 * width alone says, as it says how many columns there are.
 */
export const headLines = (series: readonly Series[], at: Said & { width: number }): 1 | 2 =>
	series.every((one) => beside(one, at)) ? 1 : 2;

/** The room a head of some lines takes over its plot: its lines, and a gap so it reads as the panel's title and not as a label on its top grid line. */
export const headRoom = (lines: 1 | 2) => lines * LINE.name + 4;

/**
 * The name and the value: the name at the left, cut only when wider than the panel; the
 * value at the right on a head of one line, which the panels take only where every name fits
 * beside its value (`headLines`), and under the name on a head of two. The value is left out
 * when it is wider than the panel.
 */
export function headNodes(at: PanelPlace, said: Said): SceneNode[] {
	const { head, series } = at;
	const { env } = said;
	const name = nameIn(series.label, head.width, env);
	const value = headValue(series, said);
	const place =
		head.height > LINE.name
			? { x: head.x, y: head.y + LINE.name, anchor: "start" as const }
			: { x: head.x + head.width, y: head.y, anchor: "end" as const };
	return [
		...(name === undefined
			? []
			: [
					{
						kind: "text" as const,
						part: "name" as const,
						x: head.x,
						y: head.y,
						text: name,
						...wholeOf(name, series.label),
						...TEXT.name,
						baseline: "hanging" as const,
					},
				]),
		...(value === undefined || value.width > head.width
			? []
			: [
					{
						kind: "text" as const,
						part: "value" as const,
						text: value.text,
						...TEXT.value,
						...place,
						baseline: "hanging" as const,
					},
				]),
	];
}
