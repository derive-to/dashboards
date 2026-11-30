import { pathRound } from "../scene/markup";
import type { Paint, SceneNode, TintFill } from "../scene/types";
import type { TextMeasurer } from "../text/measure";
import { MARK, RULE, SPACE, TEXT } from "../theme";

// How strong one hue is laid on a mark that is shaded by its value: a heat grid's cells, a
// treemap's, a calendar's days, columns. The ramp runs evenly from the palest to the colour
// itself: a tint is mixed into the surface in OKLab (`scene/tint.ts`), whose lightness moves as
// the eye sees it, so even steps of strength are even steps of shade in a light theme and a dark
// one, and no ease is needed to spread the low values. The words on a cell turn white where its
// colour is deep enough for white to read better, so no ramp stops short of its colour to keep
// dark words readable. Every kind that shades marks in one hue takes these rules, so a mark of
// one value reads the same in each. A key to a shade (its two ends and a ramp between them) is
// drawn here too, for every kind that shades by value (`shadeKey`).

/**
 * How strong a hue is laid for a shade from 0 to 1, between the strength of no shade at all
 * (`least`) and of a whole one (`deepest`, the colour itself unless a kind says less): evenly.
 * A cell's ramp starts at the palest; a mark that must still be seen at its least (a column
 * shaded by its value, which is short where it is pale) starts higher.
 */
export function strengthBetween(shade: number, ends: { least: number; deepest?: number }): number {
	const deepest = ends.deepest ?? 1;
	return ends.least + (deepest - ends.least) * Math.max(0, Math.min(1, shade));
}

/** How strong a cell's hue is, from the palest to the colour itself, for its shade from 0 to 1. */
export const strengthOf = (shade: number) => strengthBetween(shade, { least: MARK.palest });

/** A cell's fill: its colour laid on the surface as strong as its shade. */
export const tintOf = (paint: Paint, shade: number): TintFill => ({
	tint: paint,
	strength: strengthOf(shade),
});

/**
 * The ramp of a key to a shade: how wide and how tall it is, and how many steps of shade it is
 * made of. Every key is drawn here, under a heat grid, under a calendar and over columns, so
 * one reads the same as another.
 */
export const RAMP = { width: 96, height: 6, steps: 5 };

/** A key to a shade: the two ends of the shade as it writes them, and how a step of its ramp is filled by how far along it is, from 0 to 1. */
type ShadeKey = {
	words: readonly [least: string, most: string];
	fill: (along: number) => { fill: TintFill };
};

/** How wide a key to a shade is: its two numbers, the ramp between them, and the room each number keeps from it. */
export const shadeKeyWidth = (words: ShadeKey["words"], measure: TextMeasurer) =>
	measure(words[0], TEXT.tick) + RAMP.width + measure(words[1], TEXT.tick) + 2 * SPACE.value;

/**
 * A key to a shade on one line, under a heat grid, under a calendar or over columns: the value at the shade's
 * least, a ramp of even steps from it to the most, each filled as a mark that far along is, and
 * the value at its most ("$0 ▬▬▬▬▬ $40K"). Its left edge is at `x` and its line's middle at
 * `middle`. A hairline runs round the ramp: its palest steps are next to the surface's own
 * colour, in a dark theme most of all, and unframed the scale would seem to start partway along.
 */
export function shadeKey(
	key: ShadeKey,
	at: { x: number; middle: number; measure: TextMeasurer },
): SceneNode[] {
	const [least, most] = key.words;
	const text = (words: string, x: number): SceneNode => ({
		kind: "text",
		part: "legend",
		x,
		y: at.middle,
		text: words,
		...TEXT.tick,
		baseline: "middle",
	});
	const from = at.x + at.measure(least, TEXT.tick) + SPACE.value;
	const width = RAMP.width / RAMP.steps;
	const top = at.middle - RAMP.height / 2;
	const steps = Array.from(
		{ length: RAMP.steps },
		(_v, i): SceneNode => ({
			kind: "rect",
			part: "legend",
			x: from + i * width,
			y: top,
			width,
			height: RAMP.height,
			...key.fill(i / (RAMP.steps - 1)),
		}),
	);
	const frame: SceneNode = {
		kind: "path",
		part: "legend",
		d: `M${pathRound(from)},${pathRound(top)}H${pathRound(from + RAMP.width)}V${pathRound(top + RAMP.height)}H${pathRound(from)}Z`,
		stroke: RULE,
		strokeWidth: MARK.hair,
	};
	return [text(least, at.x), ...steps, frame, text(most, from + RAMP.width + SPACE.value)];
}
