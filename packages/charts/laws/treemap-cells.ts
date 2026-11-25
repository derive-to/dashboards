import { keyOf, type Named, OTHER, type Scene, type TextMeasurer } from "../src/index";
import { anchored, asBounds, type Bounds, of, overlap } from "./scene";
import { PARTING } from "./scene-data";

// How the laws read a treemap: its cells, off the scene alone, and what each is owed from the
// rows given. A cell is a rect of part "cell"; Other is the cell in the quiet grey, and owes the
// sum of the rows above zero the chart left out of the cells of their own. The house numbers a
// law judges by are stated here, not imported, so a wrong number in the code cannot move them.

/** The shorter side of the least cell a pointer can find. */
const FINDABLE_PX = 12;

/** How far inside its cell every word stays, at least: off the edge, never touching it. */
const CLEAR = 2;

/** A row as the laws give it: a name, perhaps a key, and a value, which may be missing. */
export type Given = Named & { value: number | null };

/** A cell as drawn: its key, its box, its colour and how strong it is. */
type Drawn = { key: string; box: Bounds; fill: string; opacity: number };

/** Every cell of a scene. */
export const cellsOf = (scene: Scene): Drawn[] =>
	of(scene, "cell", "rect").map((rect) => ({
		key: rect.key ?? "",
		box: asBounds(rect),
		fill: typeof rect.fill === "string" ? rect.fill : rect.fill.fade,
		opacity: rect.opacity ?? 1,
	}));

/** A value above zero, as a row given owes a cell. */
const sized = (row: Given) => row.value !== null && Number.isFinite(row.value) && row.value > 0;

/** The keys of what a scene names as left out. */
export const leftKeys = (scene: Scene) => (scene.left ?? []).map((one) => one.key);

/** The keys of the cells drawn as rows of their own, sorted: every cell but Other. */
export const ownCells = (scene: Scene) =>
	cellsOf(scene)
		.filter((cell) => cell.fill !== OTHER)
		.map((cell) => cell.key)
		.toSorted();

/** The value a cell is owed: its row's, or for Other the sum of the rows above zero left out; none for a cell with no row. */
function owed(cell: Drawn, rows: readonly Given[], scene: Scene): number | undefined {
	if (cell.fill === OTHER) {
		const left = new Set(leftKeys(scene));
		return rows
			.filter((row) => sized(row) && left.has(keyOf(row)))
			.reduce((sum, row) => sum + (row.value ?? 0), 0);
	}
	return rows.find((row) => keyOf(row) === cell.key && sized(row))?.value ?? undefined;
}

/** The area a cell stands for: its box with the half gap on every side given back. */
const outer = (box: Bounds) => (box.right - box.left + PARTING) * (box.bottom - box.top + PARTING);

/**
 * Every cell whose area is not its value's share of the plot among the cells drawn, rows keyed
 * one apiece: by its key, the area drawn and the area owed. A cell with no row to owe it is one.
 * Within a pixel square and a millionth of the plot, for rounding.
 */
export function areasOff(scene: Scene, rows: readonly Given[]): string[] {
	const cells = cellsOf(scene);
	const values = cells.map((cell) => owed(cell, rows, scene));
	const total = values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
	const plot = scene.plot.width * scene.plot.height;
	return cells.flatMap((cell, i) => {
		const value = values[i];
		if (value === undefined) return [`${cell.key} has no row`];
		const want = (value / total) * plot;
		const area = outer(cell.box);
		return Math.abs(area - want) <= 1 + plot * 1e-6
			? []
			: [`${cell.key}: ${String(area)}, owed ${String(want)}`];
	});
}

/** Every two cells nearer each other than the gap, or overlapping, by their keys. */
export function crowded(scene: Scene): string[] {
	const cells = cellsOf(scene);
	const grown = (box: Bounds): Bounds => ({
		left: box.left - PARTING / 2,
		right: box.right + PARTING / 2,
		top: box.top - PARTING / 2,
		bottom: box.bottom + PARTING / 2,
	});
	return cells.flatMap((a, i) =>
		cells
			.slice(i + 1)
			.flatMap((b) => (overlap(grown(a.box), grown(b.box), 0.01) ? [`${a.key} / ${b.key}`] : [])),
	);
}

/** Every cell that reaches outside the plot, or is too small for a pointer to find. */
export function strayCells(scene: Scene): string[] {
	const { plot } = scene;
	return cellsOf(scene).flatMap(({ key, box }) => {
		const within =
			box.left >= plot.x - 0.01 &&
			box.top >= plot.y - 0.01 &&
			box.right <= plot.x + plot.width + 0.01 &&
			box.bottom <= plot.y + plot.height + 0.01;
		const small = Math.min(box.right - box.left, box.bottom - box.top) < FINDABLE_PX - 0.01;
		return within && !small ? [] : [key];
	});
}

/** Every word of a cell (a name, a value, a share) not clear inside a cell of its own key. */
export function wordsAstray(scene: Scene, measure: TextMeasurer): string[] {
	const cells = cellsOf(scene);
	const words = [
		...of(scene, "name", "text"),
		...of(scene, "value", "text"),
		...of(scene, "share", "text"),
	];
	return words.flatMap((node) => {
		const font = { size: node.size, ...(node.weight === undefined ? {} : { weight: node.weight }) };
		const box = anchored(node, { width: measure(node.text, font), height: node.size });
		const clear = cells.some(
			(cell) =>
				cell.key === node.key &&
				box.left >= cell.box.left + CLEAR &&
				box.top >= cell.box.top + CLEAR &&
				box.right <= cell.box.right - CLEAR &&
				box.bottom <= cell.box.bottom - CLEAR,
		);
		return clear ? [] : [node.text];
	});
}

/**
 * Whether the cells drawn as rows of their own, and the rows the scene names as left out, are
 * exactly the rows given: each key as often as it was given. Other stands for rows, not one.
 */
function accounted(scene: Scene, rows: readonly Given[]): boolean {
	const drawn = cellsOf(scene)
		.filter((cell) => cell.fill !== OTHER)
		.map((cell) => cell.key);
	const named = [...drawn, ...leftKeys(scene)].toSorted();
	const given = rows.map((row) => keyOf(row)).toSorted();
	return JSON.stringify(named) === JSON.stringify(given);
}

/** The rows above zero a scene names as left out: what its Other cell holds, or what is too small to draw. */
const sizedLeft = (scene: Scene, rows: readonly Given[]) => {
	const left = leftKeys(scene);
	return rows.filter((row) => sized(row) && left.includes(keyOf(row)));
};

/** How many rows a scene's Other cell holds: the rows above zero it leaves out, when it draws Other. */
export const foldedOf = (scene: Scene, rows: readonly Given[]) =>
	othersIn(scene) > 0 ? sizedLeft(scene, rows).length : 0;

/** How many rows above zero a scene leaves out as too small to draw: those left out with no Other to hold them. */
export const smallOf = (scene: Scene, rows: readonly Given[]) =>
	othersIn(scene) > 0 ? 0 : sizedLeft(scene, rows).length;

/**
 * Whether a row left out as too small is larger than a row with a cell of its own (rows keyed
 * apart): the smallest are left out, never one larger than a part that is drawn.
 */
export function smallOff(scene: Scene, rows: readonly Given[]): boolean {
	if (othersIn(scene) > 0) return false;
	const drawn = cellsOf(scene).map((cell) => valueAt(rows, cell.key) ?? 0);
	const left = sizedLeft(scene, rows).map((row) => row.value ?? 0);
	return drawn.length > 0 && Math.max(0, ...left) > Math.min(...drawn);
}

/** Every two cells whose shade runs against their values: a larger value drawn paler. */
export function shadesOff(scene: Scene, rows: readonly Given[]): string[] {
	const cells = cellsOf(scene).map((cell) => ({ ...cell, value: owed(cell, rows, scene) ?? 0 }));
	return cells.flatMap((a) =>
		cells.flatMap((b) =>
			a.value > b.value && a.opacity < b.opacity - 1e-9 ? [`${a.key} paler than ${b.key}`] : [],
		),
	);
}

/** The cell at the plot's top left corner: where the largest part is laid. */
const topLeft = (scene: Scene) =>
	cellsOf(scene).find(
		({ box }) =>
			Math.abs(box.left - scene.plot.x - PARTING / 2) < 0.01 &&
			Math.abs(box.top - scene.plot.y - PARTING / 2) < 0.01,
	);

/** Whether a scene draws any cell: a chart that is its header alone owes no cell anything. */
const cellsIn = (scene: Scene) => cellsOf(scene).length > 0;

/** Whether the cells and the rows named as left out are the rows given; a chart of no cells owes none. */
export const unaccounted = (scene: Scene, rows: readonly Given[]) =>
	cellsIn(scene) && !accounted(scene, rows);

/** How many grey Other cells a scene draws. */
export const othersIn = (scene: Scene) =>
	cellsOf(scene).filter((cell) => cell.fill === OTHER).length;

/** The value of the row a key names; none for a key no row has. */
const valueAt = (rows: readonly Given[], key: string | undefined) =>
	rows.find((row) => keyOf(row) === key)?.value ?? undefined;

/**
 * Whether the cell at the plot's top left is not the largest row with a cell of its own (rows
 * keyed apart); a chart with no such cell owes nothing.
 */
export function cornerOff(scene: Scene, rows: readonly Given[]): boolean {
	const own = cellsOf(scene).filter((cell) => cell.fill !== OTHER);
	if (own.length === 0) return false;
	const largest = Math.max(...own.map((cell) => valueAt(rows, cell.key) ?? 0));
	return valueAt(rows, topLeft(scene)?.key) !== largest;
}

/** Whether a row's value is below zero. */
export const belowZero = (row: Given) => row.value !== null && row.value < 0;

/**
 * How many lines under the plot a scene owes: one when it draws cells and some row is not drawn,
 * for having no area or for being too small to find.
 */
export function footOwed(scene: Scene, rows: readonly Given[]): number {
	const undrawn = rows.some((row) => row.value === null || row.value <= 0);
	return cellsIn(scene) && (undrawn || smallOf(scene, rows) > 0) ? 1 : 0;
}

/** A name's words with each run of spaces as one: a name broken over lines is broken at its spaces. */
const spaced = (text: string) => text.replaceAll(/ +/gu, " ");

/** What Other's name may say, whole: its name, or its name and how many parts it holds. */
const OTHER_NAME = /^Other(?: \(\d+\))?$/u;

/**
 * Every name written that is no row's: a line of a name is a run of its words, and a name cut
 * keeps the whole of its row's name as its title. The grey Other cell's lines, read together,
 * are its name ("Other") or its name and how many parts it holds ("Other (14)").
 */
export function namesOff(scene: Scene, rows: readonly Given[]): string[] {
	const labels = rows.map((row) => row.label);
	const ofRow = (text: string) => labels.some((label) => spaced(label).includes(text));
	const grey = new Set(cellsOf(scene).flatMap((cell) => (cell.fill === OTHER ? [cell.key] : [])));
	const names = of(scene, "name", "text");
	const other = names.filter((node) => grey.has(node.key ?? "")).map((node) => node.text);
	const otherOff = other.length === 0 || OTHER_NAME.test(other.join(" ")) ? [] : [other.join(" ")];
	return [
		...otherOff,
		...names.flatMap((node) => {
			if (grey.has(node.key ?? "")) return [];
			const owned = node.full === undefined ? ofRow(node.text) : labels.includes(node.full);
			return owned ? [] : [node.full ?? node.text];
		}),
	];
}
