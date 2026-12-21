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
	/**
	 * Whether its mark wears the second cue for a colour an earlier series has. Said by a chart
	 * whose legend is not in its series' order; else the first entry of a colour is the plain one.
	 */
	repeats?: boolean;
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
 * plot gives up its room. A kind that draws no colour its legend cannot name (a stack) tries
 * more rows after, up to `most`, before it gives up and says it is too small to draw.
 */
export function firstLegend<T>(
	tried: (rows: number) => T,
	holds: (one: T) => boolean,
	most = LEGEND_ROWS,
): T | undefined {
	const more = Array.from(
		{ length: Math.max(0, most - LEGEND_ROWS) },
		(_v, i) => LEGEND_ROWS + 1 + i,
	);
	for (const rows of [LEGEND_ROWS, 1, ...more]) {
		const one = tried(rows);
		if (holds(one)) return one;
	}
	return undefined;
}
/** Room under the legend before the plot: the legend's own, less than the header's gap since the legend belongs to the plot. */
const UNDER = 8;

/** The width an entry's swatch and the room after it take, before its name. */
export const SWATCH_ROOM = SWATCH + AFTER;

/** A legend laid out: its marks, its height, and how many of its items it names (the first ones). */
export type Legend = { nodes: SceneNode[]; height: number; named: number };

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
		// outside its radius stays inside the swatch, and so inside the picture. A ring is drawn
		// at the same radius, inside a full dot's edge, as on the plot.
		const hollow = item.shape === "ring";
		return dot({
			x: x + SWATCH / 2,
			y: mid,
			r: SWATCH / 2 - dotReach(0),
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

/** An item laid out: its swatch and its name, and the row of the legend it is in. */
type Entry = { swatch: SceneNode; name: Extract<SceneNode, { kind: "text" }>; row: number };

/**
 * The items laid out in rows from `x`, `y`, wrapped to `width`. A row fills the same way
 * whatever comes after it, so the entries of the first items are the first entries of all.
 */
function entriesOf(
	items: readonly LegendItem[],
	at: { x: number; y: number; width: number; measure: TextMeasurer },
): Entry[] {
	return widened(items, cutEntriesOf(items, at), at);
}

/**
 * A name alone on its row shares it with none: it takes the whole row before it is cut. The
 * rows stay as they were, so no other entry moves.
 */
function widened(
	items: readonly LegendItem[],
	laid: readonly Entry[],
	at: { width: number; measure: TextMeasurer },
): Entry[] {
	const perRow = new Map<number, number>();
	for (const entry of laid) perRow.set(entry.row, (perRow.get(entry.row) ?? 0) + 1);
	return laid.map((entry, i) => {
		const item = items[i];
		if (item === undefined || perRow.get(entry.row) !== 1 || entry.name.full === undefined)
			return entry;
		const { text, full } = fitted(item.label, at.width - SWATCH_ROOM, TEXT.name, at.measure);
		const { full: _cut, ...name } = entry.name;
		return { ...entry, name: { ...name, text, ...(full === undefined ? {} : { full }) } };
	});
}

/** The entries in rows, each name cut to `NAME_MOST` so names share a row. */
function cutEntriesOf(
	items: readonly LegendItem[],
	at: { x: number; y: number; width: number; measure: TextMeasurer },
): Entry[] {
	let left = 0;
	let row = 0;
	const repeats = repeatsOf(items.map((item) => item.color));
	return items.map((item, i): Entry => {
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
		return {
			swatch: swatch(item, x, mid, item.repeats ?? repeats[i] === true),
			name: {
				kind: "text",
				part: "legend",
				x: x + SWATCH_ROOM,
				y: mid,
				text: label,
				...(full === undefined ? {} : { full }),
				...TEXT.name,
				baseline: "middle",
			},
			row,
		};
	});
}

/** How tall a legend of the first `count` entries is: their rows, and the room under them; none for none. */
const heightOf = (entries: readonly Entry[], count: number) =>
	count === 0 ? 0 : ((entries[count - 1]?.row ?? 0) + 1) * LEGEND_LINE + UNDER;

/** A legend of entries laid out: their marks and their height. */
const legendOf = (entries: readonly Entry[]): Legend => ({
	nodes: entries.flatMap((entry) => [entry.swatch, entry.name]),
	height: heightOf(entries, entries.length),
	named: entries.length,
});

/** The legend's items in rows from `x`, `y`, wrapped to `width`. */
export const legend = (
	items: readonly LegendItem[],
	at: { x: number; y: number; width: number; measure: TextMeasurer },
): Legend => legendOf(entriesOf(items, at));

export type CappedAt = { x: number; y: number; width: number; rows: number; env: Env };

/**
 * The count of the entries past the first `count`, after the last name shown, when it fits in
 * the row: nothing when it does not.
 */
function restAfter(
	entries: readonly Entry[],
	count: number,
	at: CappedAt,
): SceneNode[] | undefined {
	const { env } = at;
	const last = entries[count - 1]?.name;
	if (last === undefined) return undefined;
	const x = last.x + env.measure(last.text, TEXT.name) + BETWEEN;
	// Written in the whole width, so it is cut only when it could not fit anyway.
	const more = moreLine(entries.length - count, { x, y: last.y, width: at.x + at.width, env });
	const words = more.find((node) => node.kind === "text");
	const fits = words?.kind === "text" && x + env.measure(words.text, TEXT.tick) <= at.x + at.width;
	return fits ? more : undefined;
}

/**
 * A legend held to some rows: the first items that fit, in order, then a count of the rest
 * ("and 3 more"). Nothing when not even one item and the count fit. The items are laid out
 * once, and each count tried asks only of its last entry, so a legend of thousands is worked
 * out in one pass.
 */
export function cappedLegend(items: readonly LegendItem[], at: CappedAt): Legend | undefined {
	const most = at.rows * LEGEND_LINE + UNDER;
	const measured = { ...at, measure: at.env.measure };
	const entries = cutEntriesOf(items, measured);
	// All of them fit: each name alone on its row is written whole. Past the rows, the names stay
	// cut, so the count of the rest has its room after the last one.
	if (heightOf(entries, entries.length) <= most) return legendOf(widened(items, entries, measured));
	for (let count = entries.length; count > 0; count--) {
		if (heightOf(entries, count) > most) continue;
		const more = count === entries.length ? [] : restAfter(entries, count, at);
		if (more === undefined) continue;
		const made = legendOf(entries.slice(0, count));
		return { ...made, nodes: [...made.nodes, ...more] };
	}
	return undefined;
}
