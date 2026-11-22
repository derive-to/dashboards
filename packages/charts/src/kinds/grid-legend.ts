import { pathRound } from "../scene/markup";
import type { SceneNode } from "../scene/types";
import { INK, LINE, MARK, RULE, SPACE, TEXT } from "../theme";
import { BEST_KEY, RAMP } from "./grid-layout";
import { fillOf, type GridAt, OUTLINE, roundedPath } from "./grid-marks";

// A grid's legend: what its light and dark mean, under the rows. The least value of the range
// the shade runs between, a ramp of steps from it to the most, each filled as a cell holding its
// value is, the most value, and the measure's name: "14% ▬▬▬▬ 49% accepted". It is drawn whether
// or not the cells write their numbers, so a grid can be read either way. After the name, the
// key of the one cell the grid outlines: a small outlined square and "Highest" (or "Lowest").

/**
 * The legend under the rows, the top of its room at `y`; nothing when there is none, or when the
 * rows drawn have no cell for it to explain.
 */
export function legendNodes(at: GridAt, y: number): SceneNode[] {
	const { layout, measure, env } = at;
	const { legend } = layout;
	if (legend === undefined || layout.filled.length === 0) return [];
	const [low, high] = legend.ends;
	const middle = y + SPACE.under + LINE.tick / 2;
	const text = (words: string, x: number): SceneNode => ({
		kind: "text",
		part: "legend",
		x,
		y: middle,
		text: words,
		...TEXT.tick,
		baseline: "middle",
	});
	const after = (words: string, x: number) => x + env.measure(words, TEXT.tick) + SPACE.value;
	const [least, most] = legend.words;
	// Under the cells' left edge, or from the picture's own where the row names leave no room.
	const start = legend.edge ? 0 : layout.across.from;
	const from = after(least, start);
	const width = RAMP.width / RAMP.steps;
	// Even steps of value from the least to the most, each end exactly as its own cell is filled.
	const steps = Array.from({ length: RAMP.steps }, (_v, i): SceneNode => {
		const along = i / (RAMP.steps - 1);
		return {
			kind: "rect",
			part: "legend",
			x: from + i * width,
			y: middle - RAMP.height / 2,
			width,
			height: RAMP.height,
			...fillOf({ value: low * (1 - along) + high * along }, at),
		};
	});
	const end = from + RAMP.width + SPACE.value;
	// A hairline round the ramp: its palest steps are next to the surface's own colour, in a
	// dark theme most of all, and unframed the scale would seem to start partway along.
	const top = middle - RAMP.height / 2;
	const frame: SceneNode = {
		kind: "path",
		part: "legend",
		d: `M${pathRound(from)},${pathRound(top)}H${pathRound(from + RAMP.width)}V${pathRound(top + RAMP.height)}H${pathRound(from)}Z`,
		stroke: RULE,
		strokeWidth: MARK.hair,
	};
	const named = after(most, end);
	return [
		text(least, start),
		...steps,
		frame,
		text(most, end),
		...(legend.named ? [text(measure.label, named)] : []),
		// The key stands only where its cell is drawn: the best may be in a row there was no room for.
		...(legend.best === undefined || layout.best === undefined
			? []
			: bestKey(legend.best, { x: after(measure.label, named) - SPACE.value, middle, text })),
	];
}

/** The key of the outlined cell, after the legend's name: a small outlined square, then its word. */
function bestKey(
	word: string,
	at: { x: number; middle: number; text: (words: string, x: number) => SceneNode },
): SceneNode[] {
	const x = at.x + BEST_KEY.lead;
	const box = { x, y: at.middle - BEST_KEY.size / 2, width: BEST_KEY.size, height: BEST_KEY.size };
	return [
		{
			kind: "path",
			part: "legend",
			d: roundedPath(box, MARK.round),
			stroke: INK,
			strokeWidth: OUTLINE,
		},
		at.text(word, x + BEST_KEY.size + SPACE.value),
	];
}
