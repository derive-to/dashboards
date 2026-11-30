import { signed } from "../data/format";
import type { Env, Reads, Reference } from "../data/types";
import { zeroLine } from "../marks/axes";
import { marked, uprightNotes } from "../marks/notes";
import { xGrid } from "../marks/x-axis";
import type { Box, SceneNode } from "../scene/types";
import { type BarLayout, LANE } from "./bars-layout";
import type { Against, Says } from "./bars-read";
import { rowsZero, slotsOf } from "./row-chart";

// What bars read around a level draw besides their rows: the axis under them, which counts from
// the level (0, +2, −2), since bars that start at 12.4 over an axis that reads 12, 14, 16 would
// be a bar chart cut off at its foot; and the level's line carried up over the rows to its name
// and its value. The line down the rows is the zero line of that axis, drawn as every zero line.

/** What the level's marks are drawn with: how a difference is written, and the room. */
type LevelAt = { says: Says; env: Env };

/**
 * How the axis's numbers read: as differences from the level, each with the sign of its side.
 * A share's are in points when the host says how; with no way to write points a difference in a
 * share has no honest number (2% would read as a rate), so the axis keeps its hairlines alone.
 */
function differenceReads({ measure, points }: Says): Reads | undefined {
	const signedBy =
		(write: (size: number, beside?: number) => string) => (difference: number, beside?: number) =>
			signed(Math.sign(difference), write(Math.abs(difference), beside));
	if (measure.share !== true)
		return { ...measure, tick: signedBy(measure.tick), text: signedBy(measure.text) };
	return points === undefined ? undefined : { tick: signedBy(points), text: signedBy(points) };
}

/**
 * The stretches of the plot that rows are drawn in, top to bottom: the rows over the line that
 * counts the rows left out, and those kept from further down, under it.
 */
function stretches({ plot, frame, kept, moreSlot }: BarLayout): Box[] {
	const run = (from: number, to: number) => ({
		...plot,
		y: frame.top + from * frame.rowHeight,
		height: (to - from) * frame.rowHeight,
	});
	return [run(0, moreSlot), run(moreSlot + 1, slotsOf(kept))].filter((box) => box.height > 0);
}

/**
 * The axis under the rows: an upright hairline at each round difference, and the numbers that
 * fit. The hairlines run down the rows only, as the zero line does, so none strikes through the
 * line that counts the rows left out.
 */
export function axisNodes(layout: BarLayout, at: LevelAt): SceneNode[] {
	const { around, plot, frame } = layout;
	if (around === undefined) return [];
	const reads = differenceReads(at.says);
	const grid = (box: Box) =>
		xGrid(around.axis, {
			plot: box,
			place: around.place,
			reads,
			measure: at.env.measure,
			min: frame.left,
			max: at.env.width,
		});
	const lines = stretches(layout).flatMap((box) => grid(box).filter((n) => n.kind === "line"));
	const numbers = reads === undefined ? [] : grid(plot).filter((n) => n.kind === "text");
	return [...lines, ...numbers];
}

/**
 * The level's line over the rows, and its name with its value beside the line's top ("Average
 * 12.4"), set as every level is named: the name cut to its room, the value never.
 */
function levelNodes(level: Reference, layout: BarLayout, at: LevelAt): SceneNode[] {
	const { plot, base } = layout;
	const place = () => base;
	const room = {
		plot,
		measure: at.env.measure,
		lane: LANE,
		sides: { min: 0, max: at.env.width },
	};
	const notes = uprightNotes([level], { place, text: at.says.measure.text }, room);
	const over = { from: plot.y - LANE, to: plot.y };
	return [
		...zeroLine({ min: 0, max: 0 }, { plot, place, upright: true, span: over }),
		...marked(notes, room).names,
	];
}

/**
 * The line the bars start at, down each run of rows drawn: zero's, or the level's, carried up
 * to its name. None where the names are inside the bars, which start at the picture's edge: a
 * line there would be half off it.
 */
export function baseNodes(layout: BarLayout, at: LevelAt & { against: Against }): SceneNode[] {
	if (layout.inside) return [];
	const { frame, plot, base, kept } = layout;
	const down = rowsZero(
		kept.map(({ slot }) => slot),
		{ frame, x: () => base, plot },
	);
	return at.against.kind === "level"
		? [...levelNodes(at.against.level, layout, at), ...down]
		: down;
}
