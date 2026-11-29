import { type Env, type Scene, SURFACE } from "../src/index";
import { TEXT } from "../src/theme";
import { flat, of, textBoxes } from "./scene";
import { runsOf } from "./scene-data";
import { numeric } from "./scene-ticks";

export {
	arrowFor,
	paintFor,
	percentRead,
	signFor,
	signIn,
	wayAsWritten,
	wayFromLevel,
	wayIn,
	worthFor,
	worthsIn,
} from "./change-reads";
export { type Painted, paintsOff, palette, placed } from "./scene-paints";

// How a reader reads what a scene draws, past where each mark is: whether a tick is a number
// and reads the same as the next, whether a text is set in the style of its job, how far a
// path's runs reach, which numbers the zero line strikes through, and where a bar lying down
// starts and how long it is. How a change is written and read is in `change-reads.ts`, passed
// on here. Worked out from the scene and the data alone, as the rest of the law helpers are. The
// palette rule (`scene-paints.ts`) is the laws' own, never the chart's, and is passed on here.

/** Items in groups by a key, each group in the order `by` sorts them. */
function linesOf<T>(items: readonly T[], key: (item: T) => string, by: (item: T) => number): T[][] {
	return [...Map.groupBy(items, key).values()].map((group) =>
		group.toSorted((a, b) => by(a) - by(b)),
	);
}

/**
 * Every value tick with the frame it is in: a group at the scene's top that holds it (a panel
 * of small multiples is one), or the scene itself. Numbers in different frames are on
 * different axes, though they line up at one x.
 */
const framedTicks = (scene: Scene) =>
	scene.nodes.flatMap((node, frame) =>
		flat([node]).flatMap((tick) =>
			tick.kind === "text" && tick.part === "tick" && numeric(tick.text)
				? [{ tick, frame: node.kind === "group" ? frame : -1 }]
				: [],
		),
	);

/**
 * A scene's value ticks in their axes: along an axis beside a plot (numbers set to end at one
 * x, each centred on its height, top to bottom) and under one (numbers centred at one y,
 * hanging under the plot, left to right), frame by frame. A label under a plot set from the
 * plot's edge (a panel's first and last period) is on neither.
 */
function axesOf(scene: Scene) {
	const ticks = framedTicks(scene);
	return {
		beside: linesOf(
			ticks.filter(({ tick }) => tick.anchor === "end" && tick.baseline === "middle"),
			({ tick, frame }) => `${String(frame)} ${tick.x.toFixed(3)}`,
			({ tick }) => tick.y,
		),
		under: linesOf(
			ticks.filter(({ tick }) => tick.anchor === "middle" && tick.baseline === "hanging"),
			({ tick, frame }) => `${String(frame)} ${tick.y.toFixed(3)}`,
			({ tick }) => tick.x,
		),
	};
}

/**
 * Every value tick written the same as the tick next to it on its axis, beside a plot or under
 * it. A time axis may name a month twice; its names are not numbers.
 */
export function repeatedTicks(scene: Scene): string[] {
	const { beside, under } = axesOf(scene);
	return [...beside, ...under].flatMap((line) =>
		line.slice(1).flatMap(({ tick }, i) => (tick.text === line[i]?.tick.text ? [tick.text] : [])),
	);
}

/**
 * Every number that stands alone on a value axis: one number gives no scale, so an axis writes
 * two or more, or none. The axis beside a plot is a value axis in every kind; the one under it
 * only where the kind says so (`under`): a chart over time names its periods there, and a
 * period's name may be a bare number ("9", "2026") and stand alone.
 */
export function loneTicks(scene: Scene, under = false): string[] {
	const axes = axesOf(scene);
	return [...axes.beside, ...(under ? axes.under : [])].flatMap((line) =>
		line.length === 1 ? line.map(({ tick }) => tick.text) : [],
	);
}

/** The style each job's text is set in, in every kind: the house's own, not a kind's. */
const STYLED = { name: TEXT.name, tick: TEXT.tick } as const;

/** Every name not set in the name style and every tick not set in the tick style, by its words. */
export function offStyle(scene: Scene): string[] {
	return (["name", "tick"] as const).flatMap((part) =>
		of(scene, part, "text").flatMap((node) =>
			node.size === STYLED[part].size && node.fill === STYLED[part].fill
				? []
				: [`${part} "${node.text}" at ${String(node.size)} in ${node.fill}`],
		),
	);
}

/**
 * How far across each run of a path reaches, from its lowest x to its highest. A run is judged
 * whole, since a curve's control points and a step's corners part one span in pieces.
 */
function pathRuns(d: string): { from: number; to: number }[] {
	return runsOf(d).flatMap((run) => {
		const xs = run.every.map((p) => p.x);
		return xs.length === 0 ? [] : [{ from: Math.min(...xs), to: Math.max(...xs) }];
	});
}

/** The runs of some paths that reach from one side of a gap to the other. */
export const across = (
	ds: readonly string[],
	gaps: readonly { from: number; to: number }[],
): { from: number; to: number }[] =>
	ds
		.flatMap((d) => pathRuns(d))
		.filter((run) => gaps.some((gap) => run.from <= gap.from + 0.01 && run.to >= gap.to - 0.01));

/**
 * The numbers written across the zero line of a chart of rows, read off the scene alone: each
 * value whose box reaches past the line on both sides by more than a hair, so the line strikes
 * it through. None when the chart draws no zero line.
 */
export function acrossZero(scene: Scene, env: Pick<Env, "measure">): string[] {
	const zero = of(scene, "zero", "line")[0]?.x1;
	if (zero === undefined) return [];
	const hair = 0.5;
	return textBoxes(scene, env.measure)
		.filter((t) => t.part === "value" && t.box.left < zero - hair && t.box.right > zero + hair)
		.map((t) => t.text);
}

/**
 * Every dot not drawn as a dot is in every kind: filled in its colour with a ring of the surface
 * round it (so it parts from a line or a dot under it), or hollow, the surface inside a stroke of
 * its own colour. A dot with no ring, a ring of no width, or a hollow dot with a surface stroke
 * (drawn as nothing) is one.
 */
export function offRing(scene: Scene): string[] {
	return flat(scene.nodes).flatMap((node) => {
		if (node.kind !== "circle") return [];
		const ringed = (node.strokeWidth ?? 0) > 0 && node.stroke !== undefined;
		const filled = node.fill !== undefined && node.fill !== SURFACE && node.stroke === SURFACE;
		const hollow = node.fill === SURFACE && node.stroke !== SURFACE;
		return ringed && (filled || hollow)
			? []
			: [`a ${String(node.part)} dot filled ${String(node.fill)}, ringed ${String(node.stroke)}`];
	});
}

/** A bar as drawn. */
type Rect = Extract<Scene["nodes"][number], { kind: "rect" }>;

/** Bars lying down read whole: each bar's length from zero (below zero for a loss), and every bar that does not start there. */
export type FromZero = { marks: { key: string | undefined; at: number }[]; adrift: string[] };

/**
 * Each bar lying down read whole from the zero line at `zero` (rule 58): a gain starts there
 * (its left edge on it) and its length is its width; a loss starts there at its right edge,
 * and its length is its width below zero. A bar at its least width (`least`, typed where the
 * bar is drawn) stands for a value too small to see, and need only touch the line: it reads as
 * its width, on the side its middle is on. Any other bar with neither edge on the line is
 * adrift, by its key, whatever its length: a bar moved off the line, its number with it, is a
 * fault however long it is.
 */
export function barsFromZero(bars: readonly Rect[], at: { zero: number; least: number }): FromZero {
	const read = bars.map((bar) => ({ key: bar.key, length: lengthFrom(bar, at), x: bar.x }));
	return {
		marks: read.flatMap(({ key, length }) => (length === undefined ? [] : [{ key, at: length }])),
		adrift: read.flatMap(({ key, length, x }) =>
			length === undefined ? [`${String(key)} starts ${String(x - at.zero)} from zero`] : [],
		),
	};
}

/** A bar's length from the zero line, below zero for a loss; nothing for a bar adrift of it. */
function lengthFrom(bar: Rect, at: { zero: number; least: number }): number | undefined {
	const { zero, least } = at;
	const slack = 1e-6 + 1e-9 * Math.abs(zero);
	const [left, right] = [bar.x, bar.x + bar.width];
	if (Math.abs(left - zero) <= slack) return bar.width;
	if (Math.abs(right - zero) <= slack) return -bar.width;
	const thin = bar.width <= least + slack && left <= zero && right >= zero;
	if (!thin) return undefined;
	return (left + right) / 2 < zero ? -bar.width : bar.width;
}

/**
 * The names of levels that end cut short. A level is named by its name and then its value, so
 * a name that ends in an ellipsis has had its number cut: "95th percentile 6…" for 606.
 */
export const cutLevels = (scene: Scene) =>
	of(scene, "reference", "text")
		.map((name) => name.text)
		.filter((text) => text.endsWith("…"));

/**
 * Every colour a chart of colours draws a mark in that nothing on screen names: a mark (`part`)
 * whose fill no swatch of its legend wears (a stack's), or whose key no name written carries (a
 * parts bar's segment, named over it or in its row). A chart that names its colours names every
 * one it draws, or draws none.
 */
export function unnamedColours(scene: Scene, by: "legend" | "name"): string[] {
	const nodes = flat(scene.nodes);
	const marks = nodes.flatMap((n) => (n.kind === "rect" && n.part === "bar" ? [n] : []));
	const swatches = new Set(
		nodes.flatMap((n) =>
			n.part === "legend" && n.kind === "rect"
				? [typeof n.fill === "string" ? n.fill : "", n.stroke ?? ""]
				: [],
		),
	);
	const named = new Set(
		nodes.flatMap((n) =>
			n.kind === "text" && n.part === "name" && n.key !== undefined ? [n.key] : [],
		),
	);
	return marks
		.filter((mark) =>
			by === "legend"
				? !swatches.has(typeof mark.fill === "string" ? mark.fill : "")
				: !named.has(mark.key ?? ""),
		)
		.map((mark) => `${String(mark.key)} in ${JSON.stringify(mark.fill)}`);
}

/**
 * Every line under a plot that names or counts what a chart did not draw, when it is cut or
 * counts the rest of a reason after no name ("Below zero: 1 more"): such a line is written
 * whole, a count of the rest follows a name, and with no room for one name a reason it says one
 * count that fits, the names in the summary and the reader's table.
 */
export function linesUnderCut(scene: Scene): string[] {
	const foot = scene.plot.y + scene.plot.height - 0.5;
	return flat(scene.nodes).flatMap((node) =>
		node.kind === "text" &&
		node.part === "more" &&
		node.y > foot &&
		(node.full !== undefined || /(?:^|[:.] )\d+ more\b/u.test(node.text))
			? [node.text]
			: [],
	);
}
