import type { Reference } from "../data/types";
import { type Circle, covers, overlaps } from "../layout/place-labels";
import type { Box, SceneNode } from "../scene/types";
import { fitText, type TextMeasurer } from "../text/measure";
import { MUTED, TYPE } from "../theme";

// What a scatter is read against: a median or an average on either axis, as a dashed grey line
// across the plot, named in small grey words at one end. A name tries a few places along its
// line and takes the first that is inside the plot, clear of every dot and of the names placed
// before it; a name with no such place is left out, and its dashed line stays. The boxes the
// names take are handed back, so the dots' names keep clear of them.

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
	/** The dots no name may cover. */
	dots: readonly Circle[];
};

/** A place a name may take: its box, and where its text is set. */
type Spot = { box: Box; set: { x: number; anchor: "start" | "end" } };

type Named = { line: SceneNode; text: string; spots: readonly Spot[] };

/** A spot for a name of a width, its left edge at `left`, set from that side. */
const spot = (left: number, top: number, at: { width: number; end: boolean }): Spot => ({
	box: { x: left, y: top, width: at.width, height: TYPE.tick },
	set: at.end ? { x: left + at.width, anchor: "end" } : { x: left, anchor: "start" },
});

/** A reference's name, cut to the plot's width, and how wide it is. */
function nameOf(words: string, at: ReferenceAt) {
	const text = fitText(words, at.plot.width - 2 * OFF, FONT, at.measure);
	return { text, width: at.measure(text, FONT) };
}

/** A level line for a reference on the y axis, named above or below it, at its left or right end. */
function level(reference: Reference, at: ReferenceAt): Named | undefined {
	const { plot } = at;
	const y = at.y(reference.value);
	if (y < plot.y || y > plot.y + plot.height) return undefined;
	const { text, width } = nameOf(`${reference.label} ${at.yText(reference.value)}`, at);
	const above = y - OFF - TYPE.tick;
	const below = y + OFF;
	const left = plot.x + OFF;
	const right = plot.x + plot.width - OFF - width;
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
		spots: [
			spot(left, above, { width, end: false }),
			spot(left, below, { width, end: false }),
			spot(right, above, { width, end: true }),
			spot(right, below, { width, end: true }),
		],
	};
}

/** An upright line for a reference on the x axis, named beside it at its top or its bottom. */
function upright(reference: Reference, at: ReferenceAt): Named | undefined {
	const { plot } = at;
	const x = at.x(reference.value);
	if (x < plot.x || x > plot.x + plot.width) return undefined;
	const { text, width } = nameOf(`${reference.label} ${at.xText(reference.value)}`, at);
	const top = plot.y + 2;
	const bottom = plot.y + plot.height - 2 - TYPE.tick;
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
		spots: [
			spot(x + OFF, top, { width, end: false }),
			spot(x - OFF - width, top, { width, end: true }),
			spot(x + OFF, bottom, { width, end: false }),
			spot(x - OFF - width, bottom, { width, end: true }),
		],
	};
}

/** Whether a name's box is inside the plot: a plot too short for it leaves the line unnamed. */
const within = (box: Box, plot: Box) =>
	box.x >= plot.x &&
	box.y >= plot.y &&
	box.x + box.width <= plot.x + plot.width &&
	box.y + box.height <= plot.y + plot.height;

/** The reference lines of both axes, their names that touch nothing, and the boxes those take. */
export function scatterReferences(
	references: { x?: readonly Reference[]; y?: readonly Reference[] },
	at: ReferenceAt,
): { lines: SceneNode[]; names: SceneNode[]; taken: Box[] } {
	const all = [
		...(references.y ?? []).map((r) => level(r, at)),
		...(references.x ?? []).map((r) => upright(r, at)),
	].filter((named) => named !== undefined);
	const kept: { text: string; spot: Spot }[] = [];
	const clear = (s: Spot) =>
		within(s.box, at.plot) &&
		!kept.some((k) => overlaps(k.spot.box, s.box, 2)) &&
		!at.dots.some((dot) => covers(s.box, dot));
	for (const named of all) {
		const found = named.spots.find((s) => clear(s));
		if (found !== undefined) kept.push({ text: named.text, spot: found });
	}
	const names = kept.map(
		({ text, spot: s }): SceneNode => ({
			kind: "text",
			part: "reference",
			...s.set,
			y: s.box.y + TYPE.tick / 2,
			text,
			size: TYPE.tick,
			fill: MUTED,
			baseline: "middle",
			halo: true,
		}),
	);
	return { lines: all.map((named) => named.line), names, taken: kept.map((k) => k.spot.box) };
}
