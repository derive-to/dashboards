import type { Env, Header, Measure } from "../data/types";
import { headerHeight, headerNodes } from "../layout/frame";
import { X_ROOM } from "../marks/axes";
import { xGrid } from "../marks/x-axis";
import { placeOn, valueAxis } from "../scale/value";
import type { HoverStop, Scene, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { INK, MUTED, SURFACE, seriesPaint, TYPE } from "../theme";
import { type DumbbellRow, type RowAt, rowNodes, VALUE } from "./dumbbell-row";
import { ordered, stopOf, summaryOf } from "./dumbbell-words";

// A dumbbell: each thing's value then and now, one row per thing, lying down like ranked bars
// so every name has room. The hollow dot is where it was, the filled dot where it is, and the
// bar between them is the change, coloured by whether it went the way the measure wants. A key
// under the header names the two dots; a light axis under the rows gives the scale.

export type { DumbbellRow } from "./dumbbell-row";

export type DumbbellOptions = Header & {
	measure: Measure;
	/** What the hollow dot is ("Last year") and what the filled dot is ("This year"). */
	fromLabel: string;
	toLabel: string;
	/** By the value now, largest first (the default), by the change, or in the order given. */
	sort?: "to" | "change" | "given";
	/** The palette place of the colour used when the measure has no better way. */
	slot?: number;
};

const NAME = { size: TYPE.label };
const ROW = { most: 34, least: 20 };
const KEY = 26;
const SOURCE_ROOM = 22;
/** Room between a dot's centre and the edge of its number. */
const OFF = 11;

/** The two dots named under the header: hollow for then, filled for now. */
function keyNodes(options: DumbbellOptions, at: { y: number; env: Env }): SceneNode[] {
	const half = at.env.width / 2 - 20;
	const from = fitText(options.fromLabel, half, NAME, at.env.measure);
	const to = fitText(options.toLabel, half, NAME, at.env.measure);
	const mid = at.y + 9;
	const second = 14 + at.env.measure(from, NAME) + 16;
	const word = (text: string, x: number): SceneNode => ({
		kind: "text",
		part: "key",
		x,
		y: mid,
		text,
		size: TYPE.label,
		fill: INK,
		baseline: "middle",
	});
	return [
		{
			kind: "circle",
			part: "key",
			cx: 5,
			cy: mid,
			r: 4,
			fill: SURFACE,
			stroke: MUTED,
			strokeWidth: 2,
		},
		word(from, 14),
		{
			kind: "circle",
			part: "key",
			cx: second + 5,
			cy: mid,
			r: 5,
			fill: INK,
			stroke: SURFACE,
			strokeWidth: 1.5,
		},
		word(to, second + 14),
	];
}

/** Where the rows go, how wide the names are, and where a value sits along a row. */
function layoutOf(rows: readonly DumbbellRow[], options: DumbbellOptions, env: Env) {
	const widest = (texts: readonly string[], font: { size: number; weight?: number }) =>
		Math.max(0, ...texts.map((t) => env.measure(t, font)));
	const names = Math.ceil(
		Math.min(
			env.width * 0.38,
			widest(
				rows.map((r) => r.label),
				NAME,
			),
		),
	);
	const values = rows.flatMap((r) =>
		[r.from, r.to].filter((v): v is number => v !== null && Number.isFinite(v)),
	);
	const texts = values.map((v) => `${options.measure.text(v)} ↑`);
	const room = Math.ceil(widest(texts, VALUE)) + OFF;
	const from = names + 12 + room;
	const to = Math.max(from + 1, env.width - room);
	const axis = valueAxis(values, { zero: "near", count: 4 });
	const top = headerHeight(options) + KEY;
	const tall = env.height - top - X_ROOM - (options.source === undefined ? 0 : SOURCE_ROOM);
	const rowHeight = Math.max(ROW.least, Math.min(ROW.most, tall / Math.max(1, rows.length)));
	const fit = Math.max(0, Math.min(rows.length, Math.floor(tall / rowHeight)));
	return { names, from, to, axis, top, rowHeight, fit, x: placeOn(axis, from, to) };
}

/** A row with any end that is not a number left empty, as a missing end is. */
const finite = (row: DumbbellRow): DumbbellRow => ({
	label: row.label,
	from: row.from !== null && Number.isFinite(row.from) ? row.from : null,
	to: row.to !== null && Number.isFinite(row.to) ? row.to : null,
});

/** Where the row at a place is drawn, and what it is drawn with. */
function rowAt(
	i: number,
	how: { layout: ReturnType<typeof layoutOf>; options: DumbbellOptions; env: Env },
): RowAt {
	const { layout, env } = how;
	return {
		x: layout.x,
		box: { x: 0, y: layout.top + i * layout.rowHeight, width: env.width, height: layout.rowHeight },
		names: layout.names,
		min: layout.names + 12,
		max: env.width,
		measure: how.options.measure,
		neutral: seriesPaint(how.options.slot ?? 0),
		env,
	};
}

/** Each thing's value then and now, as a dot and a dot joined by the change. */
export function dumbbellChart(
	rows: readonly DumbbellRow[],
	options: DumbbellOptions,
	env: Env,
): Scene {
	const all = ordered(
		rows.map((row) => finite(row)),
		options.sort ?? "to",
	);
	const layout = layoutOf(all, options, env);
	const shown = all.slice(0, layout.fit);
	const plot = {
		x: layout.from,
		y: layout.top,
		width: layout.to - layout.from,
		height: shown.length * layout.rowHeight,
	};
	const at = (i: number) => rowAt(i, { layout, options, env });
	const tick = options.measure.tick;
	return {
		width: env.width,
		height: env.height,
		plot,
		summary: summaryOf(all, options),
		nodes: [
			...headerNodes(env, options),
			...keyNodes(options, { y: headerHeight(options), env }),
			...(shown.length === 0
				? []
				: xGrid(layout.axis, {
						plot,
						place: layout.x,
						tick,
						measure: env.measure,
						min: layout.names + 12,
						max: env.width,
					})),
			...shown.flatMap((row, i) => rowNodes(row, at(i))),
		],
		hover: {
			snap: "y",
			stops: shown.map((row, i): HoverStop => stopOf(row, { at: at(i), options })),
		},
	};
}
