import type { Env, Header } from "../data/types";
import { headerHeight } from "../layout/frame";
import type { Paint, SceneNode } from "../scene/types";
import { fitted, type TextMeasurer } from "../text/measure";
import { LINE, MARK, repeatsOf, SURFACE, TEXT } from "../theme";
import { dot, dotReach } from "./dot";
import { moreLine } from "./more";

// A legend is the fallback, for when a series cannot be named on its own marks: stacked
// segments, or lines in a chart too narrow for labels at their ends. It sits above the plot,
// left-aligned, and wraps. An entry shows the shape it stands for: a square for a fill, a
// short stroke for a line, a dot for a dot, a ring for a hollow dot. Held to some rows, it
// names as many as fit and counts the rest, as every chart does with what it has no room for.

export type LegendItem = {
	key: string;
	label: string;
	color: Paint;
	/** The mark the entry stands for; a square when left out. */
	shape?: "square" | "line" | "dot" | "ring";
};

/**
 * A swatch's size, its corner (its own: a bar's corner would make so small a square a blob), and
 * the room after it. Every swatch beside a name is drawn by these, a legend's or a table's.
 */
export const SWATCH = 8;
export const SWATCH_CORNER = 2;
const AFTER = 6;
/** The height one row of the legend takes. */
const LEGEND_LINE = LINE.name;
/** A legend's rows at most, in every kind: past them it counts what it has no room to name. */
const LEGEND_ROWS = 2;
/** The room between two entries in a row, and before the count of those left out: wider than a swatch's room, so an entry reads as one. */
const BETWEEN = 16;
/** The most of a row one name takes, in every kind's legend and labels: a longer one is cut. */
export const NAME_MOST = 140;

/**
 * A legend tried in the house's rows, then in one: the first try that `holds`, nothing when
 * neither does. Every kind that names things in a legend gives way by this, a row before the
 * plot gives up its room.
 */
export const firstLegend = <T>(tried: (rows: number) => T, holds: (one: T) => boolean) =>
	[LEGEND_ROWS, 1].map((rows) => tried(rows)).find((one) => holds(one));
/** Room under the legend before the plot: the legend's own, less than the header's gap since the legend belongs to the plot. */
const UNDER = 8;

/** The width an entry's swatch and the room after it take, before its name. */
export const SWATCH_ROOM = SWATCH + AFTER;

export type Legend = { nodes: SceneNode[]; height: number };

/** An entry's swatch, its left edge at `x`, its middle at `mid`. */
function swatch(item: LegendItem, x: number, mid: number, repeats: boolean): SceneNode {
	// A colour an earlier entry wears is told apart as its marks are: dashed, or hollow and dashed.
	const cue = repeats ? { dash: MARK.repeat } : {};
	if (item.shape === "line")
		return {
			kind: "line",
			part: "legend",
			key: item.key,
			x1: x,
			x2: x + SWATCH,
			y1: mid,
			y2: mid,
			stroke: item.color,
			strokeWidth: MARK.line,
			...cue,
		};
	if (item.shape === "dot" || item.shape === "ring") {
		// The dot with its ring fills the swatch's square: the half of its stroke that lies
		// outside its radius stays inside the swatch, and so inside the picture.
		const hollow = item.shape === "ring";
		return dot({
			x: x + SWATCH / 2,
			y: mid,
			r: SWATCH / 2 - dotReach(0, hollow),
			color: item.color,
			hollow,
			part: "legend",
			key: item.key,
		});
	}
	return {
		kind: "rect",
		part: "legend",
		key: item.key,
		x,
		y: mid - SWATCH / 2,
		width: SWATCH,
		height: SWATCH,
		radius: SWATCH_CORNER,
		fill: item.color,
		...(repeats ? { fill: SURFACE, stroke: item.color, strokeWidth: MARK.hair, ...cue } : {}),
	};
}

/** Where a legend stands in every kind: under the header, across the whole picture. */
export const underHeader = (header: Header, env: Pick<Env, "width">) => ({
	x: 0,
	y: headerHeight(header),
	width: env.width,
});

/** The legend's items in rows from `x`, `y`, wrapped to `width`. */
export function legend(
	items: readonly LegendItem[],
	at: { x: number; y: number; width: number; measure: TextMeasurer },
): Legend {
	let left = 0;
	let row = 0;
	const repeats = repeatsOf(items.map((item) => item.color));
	const nodes = items.flatMap((item, i): SceneNode[] => {
		// A long name is cut, so one name never takes a row to itself or runs off the picture.
		const room = Math.min(NAME_MOST, at.width - SWATCH_ROOM);
		const { text: label, full } = fitted(item.label, room, TEXT.name, at.measure);
		const width = SWATCH_ROOM + at.measure(label, TEXT.name);
		if (left > 0 && left + width > at.width) {
			left = 0;
			row += 1;
		}
		const x = at.x + left;
		const mid = at.y + row * LEGEND_LINE + LEGEND_LINE / 2;
		left += width + BETWEEN;
		return [
			swatch(item, x, mid, repeats[i] === true),
			{
				kind: "text",
				part: "legend",
				x: x + SWATCH_ROOM,
				y: mid,
				text: label,
				...(full === undefined ? {} : { full }),
				...TEXT.name,
				baseline: "middle",
			},
		];
	});
	return { nodes, height: items.length === 0 ? 0 : (row + 1) * LEGEND_LINE + UNDER };
}

export type CappedAt = { x: number; y: number; width: number; rows: number; env: Env };

/** The legend of the first `count` items, the count of the rest after its last name, and whether that fits. */
function withRest(items: readonly LegendItem[], count: number, at: CappedAt) {
	const { env } = at;
	const made = legend(items.slice(0, count), { ...at, measure: env.measure });
	const left = items.length - count;
	const last = made.nodes.findLast((node) => node.kind === "text");
	if (left === 0 || last?.kind !== "text") return { made, fits: left === 0 };
	const x = last.x + env.measure(last.text, TEXT.name) + BETWEEN;
	// Written in the whole width, so it is cut only when it could not fit anyway.
	const more = moreLine(left, { x, y: last.y, width: at.x + at.width, env });
	const words = more.find((node) => node.kind === "text");
	const fits = words?.kind === "text" && x + env.measure(words.text, TEXT.tick) <= at.x + at.width;
	return { made: { ...made, nodes: [...made.nodes, ...more] }, fits };
}

/**
 * A legend held to some rows: the first items that fit, in order, then a count of the rest
 * ("and 3 more"). Nothing when not even one item and the count fit.
 */
export function cappedLegend(items: readonly LegendItem[], at: CappedAt): Legend | undefined {
	const most = at.rows * LEGEND_LINE + UNDER;
	for (let count = items.length; count > 0; count--) {
		const { made, fits } = withRest(items, count, at);
		if (fits && made.height <= most) return made;
	}
	return undefined;
}
