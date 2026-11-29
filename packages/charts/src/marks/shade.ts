import { pathRound } from "../scene/markup";
import type { Paint, SceneNode } from "../scene/types";
import type { TextMeasurer } from "../text/measure";
import { MARK, RULE, SPACE, seriesPaint, TEXT } from "../theme";

// How strong one hue is laid on a cell that is shaded by its value: a heat grid's cells, a
// treemap's. The ramp runs from the palest to the deepest the cell's words still read on, eased
// so low values lie further apart than high ones. Every kind that shades cells in one hue takes
// both rules here, so a cell of one value reads the same in both. A key to a shade (its two ends
// and a ramp between them) is drawn here too, for a kind that is no grid (`shadeKey`).

/**
 * How strong a cell's hue is, from the palest to `deepest`, for its shade from 0 to 1: eased
 * (`MARK.heatEase`), so low values lie further apart than high ones. A hue thinly laid over a
 * surface, most of all a dark one, changes least where it is faintest, and low cells would
 * otherwise read as one.
 */
export const strengthOf = (shade: number, deepest: number) =>
	strengthBetween(shade, { least: MARK.palest, deepest });

/**
 * How strong a hue is laid for a shade from 0 to 1, between the strength of no shade at all
 * (`least`) and of a whole one (`deepest`), eased as every shade is (`strengthOf`). The one rule
 * of a ramp, whatever its ends: a cell's starts at the palest, and a mark that must still be
 * seen at its least (a column shaded by its value, which is short where it is pale) starts
 * higher.
 */
export function strengthBetween(shade: number, ends: { least: number; deepest: number }): number {
	return ends.least + (ends.deepest - ends.least) * shade ** MARK.heatEase;
}

/** How deep a colour may go with words on it: its palette place's own depth, else the depth every colour holds. */
const deepestOf = (paint: Paint) => {
	const place = MARK.deepestBy.findIndex((_depth, at) => seriesPaint(at) === paint);
	return MARK.deepestBy[place] ?? MARK.deepestAny;
};

/**
 * How deep the deepest cell may go with its words on it, for the colours its cells wear: each
 * palette colour goes as deep as the ink still reads on it in the light theme and the dark
 * (`MARK.deepestBy`, which the palette law holds), and cells of several colours stop at the
 * shallowest of theirs, so one shade means one value whatever its hue.
 */
export const deepestOn = (paints: readonly Paint[]) =>
	Math.min(MARK.deepest, ...paints.map((paint) => deepestOf(paint)));

/**
 * The ramp of a key to a shade: how wide and how tall it is, and how many steps of shade it is
 * made of. A heat grid's legend draws its ramp at this size (`RAMP` in `kinds/grid-layout.ts`),
 * so a key reads the same under a grid and over columns.
 */
const KEY_RAMP = { width: 96, height: 6, steps: 5 };

/** A key to a shade: the two ends of the shade as it writes them, and how a step of its ramp is filled by how far along it is, from 0 to 1. */
type ShadeKey = {
	words: readonly [least: string, most: string];
	fill: (along: number) => { fill: Paint; opacity: number };
};

/** How wide a key to a shade is: its two numbers, the ramp between them, and the room each number keeps from it. */
export const shadeKeyWidth = (words: ShadeKey["words"], measure: TextMeasurer) =>
	measure(words[0], TEXT.tick) + KEY_RAMP.width + measure(words[1], TEXT.tick) + 2 * SPACE.value;

/**
 * A key to a shade on one line, as a heat grid's legend draws its own: the value at the shade's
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
	const width = KEY_RAMP.width / KEY_RAMP.steps;
	const top = at.middle - KEY_RAMP.height / 2;
	const steps = Array.from(
		{ length: KEY_RAMP.steps },
		(_v, i): SceneNode => ({
			kind: "rect",
			part: "legend",
			x: from + i * width,
			y: top,
			width,
			height: KEY_RAMP.height,
			...key.fill(i / (KEY_RAMP.steps - 1)),
		}),
	);
	const frame: SceneNode = {
		kind: "path",
		part: "legend",
		d: `M${pathRound(from)},${pathRound(top)}H${pathRound(from + KEY_RAMP.width)}V${pathRound(top + KEY_RAMP.height)}H${pathRound(from)}Z`,
		stroke: RULE,
		strokeWidth: MARK.hair,
	};
	return [text(least, at.x), ...steps, frame, text(most, from + KEY_RAMP.width + SPACE.value)];
}
