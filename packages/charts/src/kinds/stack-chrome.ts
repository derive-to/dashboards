import { keyOf } from "../data/rows";
import { zeroLine } from "../marks/axes";
import { unseenLine } from "../marks/more";
import { xGrid } from "../marks/x-axis";
import type { SceneNode } from "../scene/types";
import { rowsZero } from "./row-chart";
import type { StackPart } from "./stack-data";
import type { StackAt } from "./stack-marks";

// What stands around a stack's rows: the zero line down them, for stacks read by the totals at
// their ends; else the light axis along the foot, its hairlines and numbers, and its zero line;
// and the line under everything that names the values with no mark, and the parts left out, by
// why, in the words every chart names what it does not draw with: as shares, said to be left out
// of them.

/** The axis along the foot and its zero line; else, for stacks read by their totals, the zero line down the rows. */
export function scaleNodes(at: StackAt): SceneNode[] {
	const { axis, plot, x, frame, kept } = at.layout;
	if (axis === undefined)
		return rowsZero(
			kept.map(({ slot }) => slot),
			{ frame, x, plot },
		);
	return [
		...xGrid(axis, {
			plot,
			place: x,
			reads: at.arrange === "share" ? at.shares : at.measure,
			measure: at.env.measure,
			min: frame.names,
			max: at.env.width,
		}),
		...zeroLine(axis, { plot, place: x, upright: true }),
	];
}

/**
 * The line under the chart that names the values of the rows drawn that have no mark, by why, as
 * every chart names what it does not draw (`unseenLine`): missing, below zero in a stack, or zero; and
 * the parts a measure that does not add up leaves out past the palette ("Not shown"). Where the
 * bars are shares, each value is said to be left out of its row's shares too.
 */
export function noteNodes(at: StackAt, past: readonly StackPart[]): SceneNode[] {
	const unseen = at.layout.kept.flatMap(({ row }) => [...row.unseen, ...row.zero]);
	const left = past.map((part) => ({ key: keyOf(part), label: part.label, why: "past" as const }));
	return unseenLine([...unseen, ...left], {
		y: at.layout.noteY,
		width: at.env.width,
		env: at.env,
		shared: at.arrange === "share",
	});
}
