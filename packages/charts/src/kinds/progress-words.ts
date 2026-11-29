import { exactText, type Reading } from "../data/digits";
import type { Percent } from "../data/format";
import type { Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { summary, worthSaid } from "../describe";
import type { HoverStop } from "../scene/types";
import { OTHER } from "../theme";
import { type Filled, filledOf, overLimit, type Read } from "./progress-data";
import { colorOf, type ProgressAt } from "./progress-marks";

// What a progress ring says: its summary for a reader who cannot see it (the value, its share of
// the goal and the goal, and that it is over when the goal is a limit), and what a pointer finds
// on the ring. With no ring to draw it still says the value and the goal it has.

/** What a progress ring's words are written with: its measure, and its percent writer. */
export type Wording = { measure: Measure; percent: Percent };

/** One of the two as written: with every digit when it came as decimal text. */
const textOf = (one: Reading, measure: Measure) => exactText(one.value, one.digits, measure);

/** The value against its goal, where no share of it can be said. */
function against(read: Read, measure: Measure): string[] {
	const { value, goal } = read;
	if (value === undefined) return ["No value"];
	if (goal === undefined) return [textOf(value, measure), "No goal"];
	return [`${textOf(value, measure)} against Goal ${textOf(goal, measure)}`];
}

/** The value, its share of the goal and the goal; and that it is over, and worse, past a limit. */
function reached(filled: Filled, at: Wording): string {
	const { measure } = at;
	const over = overLimit(filled, measure) ? `, over${worthSaid(1, measure)}` : "";
	const goal = textOf(filled.goal, measure);
	return `${textOf(filled.value, measure)}, ${at.percent(filled.share)} of Goal ${goal}${over}`;
}

/**
 * The ring in words: what it is of, the value, its share of the goal, and the goal. Where there
 * is no ring to draw, the value and the goal it has, and for a measure that does not add up,
 * why. A ring too small to draw says the same: its words do not turn on its room.
 */
export function describeProgress(read: Read, at: Wording): string {
	const opening = [`Progress of ${at.measure.label}`];
	const filled = filledOf(read, at.measure);
	if (filled !== undefined) return summary(opening, [reached(filled, at)]);
	const whole =
		at.measure.additive !== false || read.value === undefined || read.goal === undefined;
	return summary(opening, [
		...against(read, at.measure),
		whole ? undefined : "Its values do not fill toward a goal, so no ring is drawn",
	]);
}

/**
 * What a pointer finds on the ring, anywhere in its square: the share reached as its title, the
 * value in the arc's colour and the goal in the track's; and beside the title that it is over,
 * past a limit.
 */
export function stopOf(
	filled: Filled,
	at: ProgressAt & Wording & { words: Pick<AllWords, "progress"> },
): HoverStop {
	const { plot, ring } = at.layout;
	const place = { x: ring.cx, y: ring.cy };
	return {
		key: "value",
		...place,
		title: at.percent(filled.share),
		...(at.over ? { note: at.words.progress.over } : {}),
		band: plot,
		items: [
			{
				key: "value",
				label: at.measure.label,
				value: textOf(filled.value, at.measure),
				color: colorOf(at),
				...place,
			},
			{
				key: "goal",
				label: at.words.progress.goal,
				value: textOf(filled.goal, at.measure),
				color: OTHER,
				...place,
			},
		],
	};
}
