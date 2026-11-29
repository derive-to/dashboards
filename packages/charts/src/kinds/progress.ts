import { checkInput, keysOf } from "../data/clean";
import { percentText } from "../data/format";
import type { Env, Measure, ValueIn } from "../data/types";
import { wordsOf } from "../data/words";
import { bare } from "../layout/frame";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { cleaned, filledOf, overLimit, type Progress as Given } from "./progress-data";
import { layoutOf } from "./progress-layout";
import { type ProgressAt, ringNodes } from "./progress-marks";
import { describeProgress, stopOf } from "./progress-words";

// A progress ring: how much of a goal is reached, drawn beside a headline number. One value and
// its goal, alone in whatever small box it is given, with no header, no axis and no number: the
// number beside it is the number. A grey track the whole way round is the goal; over it an arc
// from twelve o'clock clockwise is the value, as long as its share of the goal, its ends flat so
// its turn is exactly that share. At or past the goal the ring is whole, and it never laps: the
// words say the share. Past a goal the measure says is a limit (lower is better) the arc is the
// bad colour and the words say over. With no value or no goal, a goal of zero or less, a value
// below zero, or a measure that does not add up (an average fills toward nothing), it draws no
// ring and keeps its words; so too in a box under the least a plot may be.

/** A value and its goal as a host gives them: each a number, decimal text, or null. */
export type Progress<V extends ValueIn = ValueIn> = Given<V>;

export type ProgressOptions = {
	measure: Measure;
	/** The palette place of the arc's colour: a whole number from 0 to 5. */
	slot?: number;
};

/** The keys progressChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<ProgressOptions>({ measure: true, slot: true });

/** How much of a goal a value has reached, as a ring alone in its box. */
export function progressChart(given: Progress, options: ProgressOptions, env: Env): Scene {
	checkInput({ what: "progress", data: given }, options, env, {
		known: KEYS,
		needs: ["measure"],
		slot: true,
	});
	const { measure } = options;
	const read = cleaned(given);
	const wording = { measure, percent: percentText(env.locale) };
	const said = describeProgress(read, wording);
	const filled = filledOf(read, measure);
	const layout = filled === undefined ? undefined : layoutOf(filled.share, env);
	if (filled === undefined || layout === undefined) return bare(env, {}, said);
	const at: ProgressAt = {
		layout,
		own: seriesPaint(options.slot ?? 0),
		over: overLimit(filled, measure),
	};
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		summary: said,
		nodes: ringNodes(at),
		hover: {
			snap: "nearest",
			stops: [stopOf(filled, { ...at, ...wording, words: wordsOf(env) })],
		},
	};
}
