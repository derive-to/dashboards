import { drawable } from "../data/clean";
import { least, most } from "../data/range";
import type { Env, Header, Measure, Value } from "../data/types";
import { headerHeight, headerNodes } from "../layout/frame";
import type { Box, HoverStop, Paint, Scene, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { INK, MUTED, seriesPaint, TYPE } from "../theme";

// A grid of values, each cell shaded by its value: retention by cohort and month, activity by
// weekday and hour. One hue, light to dark. A cell says its number only when the number fits,
// and a cell with no value is left empty, never drawn as zero.

export type GridData = {
	rows: readonly string[];
	columns: readonly string[];
	/** `values[row][column]`. */
	values: readonly (readonly Value[])[];
};

export type GridOptions = Header & {
	measure: Measure;
	/** A second column beside the row names (a cohort's size), and the word over it. */
	sizes?: readonly string[];
	sizeTitle?: string;
	/** The word over the row names. */
	rowTitle?: string;
	/** The values the shade runs between; the data's own lowest and highest when left out. */
	range?: readonly [number, number];
	/** The palette place of the hue. */
	slot?: number;
};

const NAME = { size: TYPE.label };
const CELL = { size: TYPE.tick, weight: 500 };
const GAP = 2;
const HEAD = 20;
/** A row is this tall at most. */
const TALLEST = 30;
/**
 * How strong the hue is in the palest and the deepest cell. The deepest stops short of the full
 * hue, so the ink a cell's number is written in reads on every cell, in a light and a dark theme.
 */
const PALEST = 0.08;
const DEEPEST = 0.85;

/** The room each part takes: the row names, the sizes, the cells' box and one cell's size. */
type Layout = { names: number; sizes: number; cells: Box; step: number; row: number };

function layoutOf(data: GridData, options: GridOptions, env: Env): Layout {
	const widest = (texts: readonly string[]) =>
		most(
			texts.map((t) => env.measure(t, NAME)),
			0,
		);
	const names = Math.min(
		env.width * 0.3,
		Math.ceil(widest([...data.rows, options.rowTitle ?? ""])),
	);
	const sized = options.sizes === undefined ? [] : [...options.sizes, options.sizeTitle ?? ""];
	const sizes = sized.length === 0 ? 0 : Math.ceil(widest(sized)) + 14;
	const y = headerHeight(options) + HEAD;
	const x = names + sizes + 12;
	const room = env.height - y - (options.source === undefined ? 0 : 22);
	const row = Math.min(TALLEST, room / Math.max(1, data.rows.length));
	const width = Math.max(1, env.width - x);
	return {
		names,
		sizes,
		row,
		step: width / Math.max(1, data.columns.length),
		cells: { x, y, width, height: row * data.rows.length },
	};
}

/** How dark a value's cell is, from 0 to 1 across the range. */
function shadeOf(data: GridData, options: GridOptions): (value: number) => number {
	const all = data.values.flat().filter((v) => v !== null);
	const [low, high] = options.range ?? [least(all), most(all)];
	const span = high - low || 1;
	return (value) => Math.max(0, Math.min(1, (value - low) / span));
}

type Word = { text: string; x: number; anchor: "start" | "middle" | "end" };

/** The words over the grid: the titles, and each column's name when the names fit side by side. */
function heads(
	data: GridData,
	options: GridOptions,
	at: { layout: Layout; env: Env },
): SceneNode[] {
	const { layout, env } = at;
	const fits = data.columns.every((c) => env.measure(c, { size: TYPE.tick }) <= layout.step - 2);
	// A name wider than its column is held inside the grid's own width.
	const held = (text: string, center: number) => {
		const half = env.measure(text, { size: TYPE.tick }) / 2;
		return Math.max(layout.cells.x + half, Math.min(center, env.width - half));
	};
	const named = data.columns.flatMap((text, i): Word[] =>
		fits || i === 0 || i === data.columns.length - 1
			? [{ text, x: held(text, layout.cells.x + (i + 0.5) * layout.step), anchor: "middle" }]
			: [],
	);
	const titles: Word[] = [
		...(options.rowTitle === undefined
			? []
			: [{ text: options.rowTitle, x: 0, anchor: "start" as const }]),
		...(options.sizeTitle === undefined
			? []
			: [{ text: options.sizeTitle, x: layout.names + layout.sizes, anchor: "end" as const }]),
	];
	return [...titles, ...named].map((word) => ({
		kind: "text",
		part: "head",
		y: layout.cells.y - 7,
		size: TYPE.tick,
		fill: MUTED,
		...word,
	}));
}

/** Each row's name at the left, and its size beside it. */
function sides(
	data: GridData,
	options: GridOptions,
	at: { layout: Layout; env: Env },
): SceneNode[] {
	const { layout, env } = at;
	const side = (word: Word, row: number, fill: Paint): SceneNode => ({
		kind: "text",
		part: "name",
		y: layout.cells.y + (row + 0.5) * layout.row,
		size: TYPE.label,
		fill,
		baseline: "middle",
		...word,
	});
	return [
		...data.rows.map((name, i) =>
			side({ text: fitText(name, layout.names, NAME, env.measure), x: 0, anchor: "start" }, i, INK),
		),
		...(options.sizes ?? []).map((text, i) =>
			side({ text, x: layout.names + layout.sizes, anchor: "end" }, i, MUTED),
		),
	];
}

type Cell = { row: number; column: number; value: number; box: Box };

/** Every cell that has a value, with its box. */
function cellsOf(data: GridData, layout: Layout): Cell[] {
	return data.values.flatMap((values, row) =>
		values.flatMap((value, column): Cell[] =>
			value === null
				? []
				: [
						{
							row,
							column,
							value,
							box: {
								x: layout.cells.x + column * layout.step,
								y: layout.cells.y + row * layout.row,
								// The gap between cells is given up before a cell is: a cell is never less than nothing.
								width: Math.max(0.5, layout.step - GAP),
								height: Math.max(0.5, layout.row - GAP),
							},
						},
					],
		),
	);
}

/** A cell: its shade, and its number when the number fits inside it. */
function cellNodes(
	cell: Cell,
	at: { depth: number; hue: Paint; text: string; env: Env },
): SceneNode[] {
	const { box } = cell;
	const fits = at.env.measure(at.text, CELL) <= box.width - 6 && box.height >= 16;
	return [
		{
			kind: "rect",
			part: "cell",
			...box,
			radius: 3,
			fill: at.hue,
			opacity: PALEST + (DEEPEST - PALEST) * at.depth,
		},
		...(fits
			? [
					{
						kind: "text" as const,
						part: "cell-value",
						x: box.x + box.width / 2,
						y: box.y + box.height / 2,
						text: at.text,
						size: TYPE.tick,
						weight: 500,
						fill: INK,
						anchor: "middle" as const,
						baseline: "middle" as const,
					},
				]
			: []),
	];
}

/** A heat grid of one measure by two fields. */
export function gridChart(given: GridData, options: GridOptions, env: Env): Scene {
	const data = { ...given, values: given.values.map((row) => row.map((v) => drawable(v))) };
	const layout = layoutOf(data, options, env);
	const shade = shadeOf(data, options);
	const hue = seriesPaint(options.slot ?? 0);
	const { measure } = options;
	const cells = cellsOf(data, layout);
	const stops = cells.map(
		(cell): HoverStop => ({
			x: cell.box.x + cell.box.width / 2,
			y: cell.box.y + cell.box.height / 2,
			title: `${data.rows[cell.row] ?? ""} · ${data.columns[cell.column] ?? ""}`,
			band: cell.box,
			items: [
				{
					key: `${String(cell.row)}:${String(cell.column)}`,
					label: measure.label,
					value: measure.text(cell.value),
					color: hue,
					x: cell.box.x,
					y: cell.box.y,
				},
			],
		}),
	);
	return {
		width: env.width,
		height: env.height,
		plot: layout.cells,
		summary: `Grid of ${measure.label}: ${String(data.rows.length)} rows by ${String(data.columns.length)} columns.`,
		nodes: [
			...headerNodes(env, options),
			...heads(data, options, { layout, env }),
			...sides(data, options, { layout, env }),
			...cells.flatMap((cell) =>
				cellNodes(cell, { depth: shade(cell.value), hue, text: measure.tick(cell.value), env }),
			),
		],
		hover: { snap: "nearest", stops },
	};
}
