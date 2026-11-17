import type { Reference } from "../data/types";
import { overlaps } from "../layout/place-labels";
import type { Box, SceneNode } from "../scene/types";
import { fitText, type TextMeasurer } from "../text/measure";
import { MUTED, TYPE } from "../theme";

// What a scatter is read against: a median or an average on either axis, as a dashed grey line
// across the plot, named in small grey words at one end. Both axes can have them, so a name that
// would sit on another reference's name is left out; the boxes the names take are handed back,
// so the dots' names keep clear of them.

const FONT = { size: TYPE.tick };
/** Room between a line and its name. */
const OFF = 4;

export type ReferenceAt = {
	plot: Box;
	x: (value: number) => number;
	y: (value: number) => number;
	xText: (value: number) => string;
	yText: (value: number) => string;
	measure: TextMeasurer;
};

type Named = {
	line: SceneNode;
	text: string;
	box: Box;
	set: { x: number; anchor: "start" | "end" };
};

/** A level line for a reference on the y axis, named above its left end (below it at the top). */
function level(reference: Reference, at: ReferenceAt): Named | undefined {
	const { plot } = at;
	const y = at.y(reference.value);
	if (y < plot.y || y > plot.y + plot.height) return undefined;
	const text = fitText(
		`${reference.label} ${at.yText(reference.value)}`,
		plot.width - 2 * OFF,
		FONT,
		at.measure,
	);
	const width = at.measure(text, FONT);
	const above = y - OFF - TYPE.tick >= plot.y;
	const top = above ? y - OFF - TYPE.tick : y + OFF;
	return {
		line: {
			kind: "line",
			part: "reference",
			x1: plot.x,
			x2: plot.x + plot.width,
			y1: y,
			y2: y,
			stroke: MUTED,
			dash: "4 4",
		},
		text,
		box: { x: plot.x + OFF, y: top, width, height: TYPE.tick },
		set: { x: plot.x + OFF, anchor: "start" },
	};
}

/** An upright line for a reference on the x axis, named at its top, on the side with room. */
function upright(reference: Reference, at: ReferenceAt): Named | undefined {
	const { plot } = at;
	const x = at.x(reference.value);
	if (x < plot.x || x > plot.x + plot.width) return undefined;
	const text = fitText(
		`${reference.label} ${at.xText(reference.value)}`,
		plot.width - 2 * OFF,
		FONT,
		at.measure,
	);
	const width = at.measure(text, FONT);
	const right = x + OFF + width <= plot.x + plot.width;
	const left = right ? x + OFF : Math.max(plot.x, x - OFF - width);
	return {
		line: {
			kind: "line",
			part: "reference",
			x1: x,
			x2: x,
			y1: plot.y,
			y2: plot.y + plot.height,
			stroke: MUTED,
			dash: "4 4",
		},
		text,
		box: { x: left, y: plot.y + 2, width, height: TYPE.tick },
		set: right ? { x: left, anchor: "start" } : { x: left + width, anchor: "end" },
	};
}

/** Whether a name's box is inside the plot: a plot too short for it leaves the line unnamed. */
const within = (box: Box, plot: Box) =>
	box.x >= plot.x &&
	box.y >= plot.y &&
	box.x + box.width <= plot.x + plot.width &&
	box.y + box.height <= plot.y + plot.height;

/** The reference lines of both axes, their names that do not touch, and the boxes those take. */
export function scatterReferences(
	references: { x?: readonly Reference[]; y?: readonly Reference[] },
	at: ReferenceAt,
): { lines: SceneNode[]; names: SceneNode[]; taken: Box[] } {
	const all = [
		...(references.y ?? []).map((r) => level(r, at)),
		...(references.x ?? []).map((r) => upright(r, at)),
	].filter((named) => named !== undefined);
	const kept: Named[] = [];
	for (const named of all)
		if (within(named.box, at.plot) && !kept.some((h) => overlaps(h.box, named.box, 2)))
			kept.push(named);
	const names = kept.map(
		(named): SceneNode => ({
			kind: "text",
			part: "reference",
			...named.set,
			y: named.box.y + TYPE.tick / 2,
			text: named.text,
			size: TYPE.tick,
			fill: MUTED,
			baseline: "middle",
			halo: true,
		}),
	);
	return { lines: all.map((named) => named.line), names, taken: kept.map((named) => named.box) };
}
