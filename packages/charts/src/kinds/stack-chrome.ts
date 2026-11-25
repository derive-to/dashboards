import { zeroLine } from "../marks/axes";
import { groupsLine } from "../marks/more";
import { xGrid } from "../marks/x-axis";
import type { SceneNode } from "../scene/types";
import { rowsZero } from "./row-chart";
import type { StackAt } from "./stack-marks";

// What stands around a stack's rows: the zero line down them, for stacks read by the totals at
// their ends; else the light axis along the foot, its hairlines and numbers, and its zero line;
// and the line under everything that names the values with no mark, in the words a parts chart
// names its parts not drawn with: as shares, the missing values first, as not in the shares.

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
 * The line under the chart that names the values of the rows drawn that have no mark: missing,
 * or below zero in a stack. Where the bars are shares, a missing value is named first as left
 * out of its row's shares.
 */
export function noteNodes(at: StackAt): SceneNode[] {
	const unseen = at.layout.kept.flatMap(({ row }) => row.unseen);
	const apart = (one: (typeof unseen)[number]) => at.arrange === "share" && one.why === "none";
	return groupsLine(
		[
			{ left: unseen.filter((one) => apart(one)), says: at.words.notInShares },
			{ left: unseen.filter((one) => !apart(one)), says: at.words.notDrawn },
		],
		{ y: at.layout.noteY, width: at.env.width, env: at.env },
	);
}
