import { ENGLISH, type Env, type Header, type Measure, type Value } from "../data/types";
import { headerHeight, headerNodes } from "../layout/frame";
import type { HoverStop, Paint, Scene, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { INK, MUTED, OTHER, SURFACE, seriesPaint, TYPE } from "../theme";
import { cleaned, highestOf, ordered } from "./bars-rows";

// Ranked bars: one row per category, lying down so every name has room to be read, sorted by
// value, each bar with its number at its end. There is no axis to look across to: the numbers
// are on the bars. A tick on a bar marks what it is read against (the average of all, a goal).

export type BarRow = {
	label: string;
	value: Value;
	/** What this row is read against: drawn as a tick on its bar. */
	against?: number;
	/** Everything a limit folded together: the quiet grey, always last. */
	other?: boolean;
	/** Its own colour, over the chart's. */
	color?: string;
};

export type BarOptions = Header & {
	measure: Measure;
	/** By value, largest first (the default), or in the order given. */
	sort?: "value" | "given";
	/** The rows to keep in colour, by label; the others are grey context. */
	focus?: readonly string[];
	/** What the ticks mark, for the tooltip: "all plans". */
	againstLabel?: string;
	/** The palette place of the bars' colour. */
	slot?: number;
};

const NAME = { size: TYPE.label };
const VALUE = { size: TYPE.value, weight: 500 };
/** A row is this tall at most and at least; a bar this thick at most. */
const ROW = { most: 34, least: 20 };
const THICK = 18;
const SOURCE_ROOM = 22;

type Layout = {
	/** The width names take, where bars start and end, and a value's place between them. */
	names: number;
	from: number;
	to: number;
	x: (value: number) => number;
	rowHeight: number;
	top: number;
	/** How many rows fit. */
	fit: number;
};

function layoutOf(rows: readonly BarRow[], options: BarOptions, env: Env): Layout {
	const widest = (texts: readonly string[], font: { size: number; weight?: number }) =>
		Math.max(0, ...texts.map((t) => env.measure(t, font)));
	const texts = rows.flatMap((r) => (r.value === null ? [] : [options.measure.text(r.value)]));
	const names = Math.min(
		env.width * 0.38,
		Math.ceil(
			widest(
				rows.map((r) => r.label),
				NAME,
			),
		),
	);
	const values = Math.ceil(widest(texts, VALUE));
	const reach = rows.flatMap((r) => [r.value ?? 0, r.against ?? 0]);
	const low = Math.min(0, ...reach);
	const span = Math.max(0, ...reach) - low || 1;
	// A bar that runs left of zero has its number on its left, so room is kept there too.
	const from = names + 12 + (low < 0 ? values + 8 : 0);
	const to = Math.max(from + 1, env.width - values - 8);
	const top = headerHeight(options);
	const room = env.height - top - (options.source === undefined ? 0 : SOURCE_ROOM);
	const rowHeight = Math.max(ROW.least, Math.min(ROW.most, room / Math.max(1, rows.length)));
	return {
		names,
		from,
		to,
		top,
		rowHeight,
		fit: Math.max(1, Math.floor(room / rowHeight)),
		x: (value) => from + ((value - low) / span) * (to - from),
	};
}

type RowPlace = { layout: Layout; y: number; color: Paint; options: BarOptions; env: Env };

/** One row: its name, its bar from zero, its tick, and its number past the bar's end. */
function rowNodes(row: BarRow, at: RowPlace): SceneNode[] {
	const { layout } = at;
	const mid = at.y + layout.rowHeight / 2;
	const name: SceneNode = {
		kind: "text",
		part: "name",
		x: 0,
		y: mid,
		text: fitText(row.label, layout.names, NAME, at.env.measure),
		size: TYPE.label,
		fill: INK,
		baseline: "middle",
	};
	return row.value === null ? [name] : [name, ...barNodes(row, row.value, { ...at, mid })];
}

function barNodes(row: BarRow, value: number, at: RowPlace & { mid: number }): SceneNode[] {
	const { layout, mid } = at;
	const thick = Math.min(THICK, layout.rowHeight - 8);
	const zero = layout.x(0);
	const end = layout.x(value);
	const up = value >= 0;
	// The number sits past the bar's end, and past its tick when the tick is further out.
	const mark = row.against === undefined ? end : layout.x(row.against);
	return [
		{
			kind: "rect",
			part: "bar",
			key: row.label,
			x: Math.min(zero, end),
			y: mid - thick / 2,
			width: Math.max(1, Math.abs(end - zero)),
			height: thick,
			fill: at.color,
			radius: up ? [0, 3, 3, 0] : [3, 0, 0, 3],
		},
		...(row.against === undefined ? [] : tick(mark, mid, thick)),
		{
			kind: "text",
			part: "value",
			x: up ? Math.max(end, mark) + 7 : Math.min(end, mark) - 7,
			y: mid,
			text: at.options.measure.text(value),
			size: TYPE.value,
			weight: 500,
			fill: INK,
			anchor: up ? "start" : "end",
			baseline: "middle",
		},
	];
}

/** The tick on a bar at what it is read against, ringed so it reads on the bar and off it. */
function tick(x: number, mid: number, thick: number): SceneNode[] {
	const line = {
		kind: "line" as const,
		part: "against",
		x1: x,
		x2: x,
		y1: mid - thick / 2 - 3,
		y2: mid + thick / 2 + 3,
	};
	return [
		{ ...line, stroke: SURFACE, strokeWidth: 5 },
		{ ...line, stroke: INK, strokeWidth: 2 },
	];
}

/** What a pointer finds on a row: its value, and what it is read against. */
function stopOf(row: BarRow, at: RowPlace): HoverStop {
	const { layout, options } = at;
	const mid = at.y + layout.rowHeight / 2;
	const { measure } = options;
	const against =
		row.against === undefined
			? {}
			: { aside: `${options.againstLabel ?? ""} ${measure.text(row.against)}`.trim() };
	return {
		x: layout.from,
		y: mid,
		title: row.label,
		band: { x: 0, y: at.y, width: at.env.width, height: layout.rowHeight },
		items:
			row.value === null
				? []
				: [
						{
							key: row.label,
							label: measure.label,
							value: measure.text(row.value),
							color: at.color,
							x: layout.x(row.value),
							y: mid,
							...against,
						},
					],
	};
}

/** A row's colour: Other's grey, the context grey when another row has the focus, else the bars' own. */
function colorOf(row: BarRow, options: BarOptions): Paint {
	if (row.color !== undefined) return row.color;
	if (row.other === true) return OTHER;
	if (options.focus !== undefined && !options.focus.includes(row.label)) return MUTED;
	return seriesPaint(options.slot ?? 0);
}

/** The line under the last row that says how many rows there was no room for. */
function moreLine(left: number, at: { layout: Layout; shown: number; env: Env }): SceneNode[] {
	if (left <= 0) return [];
	const words = at.env.words ?? ENGLISH;
	return [
		{
			kind: "text",
			part: "more",
			x: 0,
			y: at.layout.top + (at.shown + 0.5) * at.layout.rowHeight,
			text: words.more(left),
			size: TYPE.tick,
			fill: MUTED,
			baseline: "middle",
		},
	];
}

/** Ranked bars of one measure by category. */
export function barChart(rows: readonly BarRow[], options: BarOptions, env: Env): Scene {
	const all = ordered(cleaned(rows), options.sort);
	const layout = layoutOf(all, options, env);
	// When the rows do not all fit, the last line says how many are left out.
	const shown = all.length <= layout.fit ? all.length : Math.max(1, layout.fit - 1);
	const places = all.slice(0, shown).map((row, i) => ({
		row,
		at: {
			layout,
			y: layout.top + i * layout.rowHeight,
			color: colorOf(row, options),
			options,
			env,
		},
	}));
	const count =
		shown === all.length
			? `${String(all.length)} rows`
			: `${String(shown)} of ${String(all.length)} rows shown`;
	return {
		width: env.width,
		height: env.height,
		plot: {
			x: layout.from,
			y: layout.top,
			width: layout.to - layout.from,
			height: places.length * layout.rowHeight,
		},
		summary: `Bar chart of ${options.measure.label} by category, ${count}.${highestOf(all, options.measure)}`,
		nodes: [
			...headerNodes(env, options),
			...places.flatMap(({ row, at }) => rowNodes(row, at)),
			...moreLine(all.length - shown, { layout, shown, env }),
		],
		hover: { snap: "y", stops: places.map(({ row, at }) => stopOf(row, at)) },
	};
}
