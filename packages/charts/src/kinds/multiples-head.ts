import type { Bucket, Env } from "../data/types";
import { wordsOf } from "../data/words";
import type { SceneNode } from "../scene/types";
import { fitOrNone, wholeOf } from "../text/measure";
import { SPACE, TEXT } from "../theme";
import type { PanelPlace } from "./multiples-layout";
import { lastSaid } from "./time-stops";

// The head of a panel of small multiples: the series' name at its left and its last value at
// its right ("so far" while its period runs), on the line over the panel's plot.

/** The name cut to a width, when even its cut form fits there; none for an empty name. */
const nameIn = (label: string, width: number, env: Env) =>
	label === "" ? undefined : fitOrNone(label, { width, font: TEXT.name, measure: env.measure });

/**
 * The name at the left of the panel's head and the last value at its right. The name comes
 * first: the value is left out when the name, cut to the room it leaves, would not fit.
 */
export function headNodes(at: PanelPlace, env: Env, buckets: readonly Bucket[]): SceneNode[] {
	const { head, series } = at;
	const { value } = lastSaid(series, buckets, wordsOf(env));
	const valueWidth = value === undefined ? 0 : env.measure(value, TEXT.value);
	const beside =
		value === undefined
			? undefined
			: nameIn(series.label, head.width - valueWidth - SPACE.names, env);
	const name = beside ?? nameIn(series.label, head.width, env);
	const top = { y: head.y, baseline: "hanging" as const };
	// Beside the name when both fit; alone when there is no name to set beside it.
	const showValue =
		value !== undefined &&
		(beside !== undefined || (name === undefined && valueWidth <= head.width));
	return [
		...(name === undefined
			? []
			: [
					{
						kind: "text" as const,
						part: "name" as const,
						x: head.x,
						text: name,
						...wholeOf(name, series.label),
						...TEXT.name,
						...top,
					},
				]),
		...(showValue
			? [
					{
						kind: "text" as const,
						part: "value" as const,
						x: head.x + head.width,
						text: value,
						...TEXT.value,
						anchor: "end" as const,
						...top,
					},
				]
			: []),
	];
}
