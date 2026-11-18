import type { Reference, Scene } from "../src/index";
import { binsIn, oneValue, placeAcross } from "./histogram-bins";
import { of } from "./scene";

// What the laws of a histogram's levels read off a scene: the levels a host marked that are
// numbers, and whether each has its line where its value stands on the bars' run of values.

/** The levels a host marked that are numbers: each is owed a line. */
export const levelsOf = (references: readonly Reference[]) =>
	references.map((r) => r.value).filter((v) => Number.isFinite(v));

/** Whether two places in pixels are the same, to a hundredth of a pixel. */
const near = (a: number, b: number) => Math.abs(a - b) <= 0.01;

/**
 * The levels not drawn where they stand: each level that is a number is owed one upright line,
 * inside the plot, at its value's place on the run of values the bars stand on, however far
 * past the bars it lies. Beside one value's one bar (which takes the plot) a level is owed its
 * line inside the plot. A chart that drew no bins owes none.
 */
export function levelsOff(scene: Scene, levels: readonly number[]): string[] {
	if (binsIn(scene).length === 0) return [];
	const { plot } = scene;
	const lines = of(scene, "reference", "line")
		.map((line) => line.x1)
		.toSorted((a, b) => a - b);
	const outside = lines.filter((x) => x < plot.x - 0.01 || x > plot.x + plot.width + 0.01);
	const count =
		lines.length === levels.length
			? []
			: [`${String(lines.length)} lines for ${String(levels.length)} levels`];
	const at = placeAcross(scene, levels);
	const owed = oneValue(binsIn(scene)) ? [] : levels.map((v) => at(v)).toSorted((a, b) => a - b);
	return [
		...count,
		...outside.map((x) => `a level's line at ${String(x)} is outside the plot`),
		...owed.flatMap((x, i) =>
			near(x, lines[i] ?? Number.NaN) ? [] : [`a level owed at ${String(x)} has no line there`],
		),
	];
}
