import {
	keyOf,
	type Named,
	OTHER,
	type Scene,
	type TextMeasurer,
	type TextNode,
} from "../src/index";
import { anchored, asBounds, type Bounds, of, overlap, pastWords, stopsOf } from "./scene";
import { PARTING } from "./scene-data";

// How the laws read a treemap: its cells, off the scene alone, and what each is owed from the
// rows given. A cell is a rect of part "cell"; Other is the cell in the quiet grey, and owes the
// sum of the rows above zero it holds: the host's own Other it is keyed by, and the rows the
// chart left out of cells of their own. The house numbers a law judges by are stated here, not
// imported, so a wrong number in the code cannot move them.

/** The shorter side of the least cell a pointer can find. */
const FINDABLE_PX = 12;

/** How far inside its cell every word stays, at least: off the edge, never touching it. */
const CLEAR = 2;

/** A row as the laws give it: a name, perhaps a key, a value, which may be missing, and perhaps a flag that it is Other. */
export type Given = Named & { value: number | null; other?: boolean };

/** Whether a row is Other as a host says it: by its flag, else by its name. */
export const otherGiven = (row: Given) => row.other ?? row.label.trim().toLowerCase() === "other";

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

/** The rows above zero a grey Other cell holds: the host's own Other it is keyed by, and the rows left out. */
const heldBy = (cell: Drawn, rows: readonly Given[], scene: Scene) => {
	const left = new Set(leftKeys(scene));
	return rows.filter((row) => sized(row) && (left.has(keyOf(row)) || keyOf(row) === cell.key));
};

/** The value a cell is owed: its row's, or for Other the sum of the rows it holds; none for a cell with no row. */
function owed(cell: Drawn, rows: readonly Given[], scene: Scene): number | undefined {
	if (cell.fill === OTHER)
		return heldBy(cell, rows, scene).reduce((sum, row) => sum + (row.value ?? 0), 0);
	return rows.find((row) => keyOf(row) === cell.key && sized(row))?.value ?? undefined;
}

/** The area a cell stands for: its box with the half gap on every side given back. */
const outer = (box: Bounds) => (box.right - box.left + PARTING) * (box.bottom - box.top + PARTING);

/**
 * Every cell whose area is not its value's share of the plot, rows keyed one apiece: by its key,
 * the area drawn and the area owed. A share is of the whole, every row above zero, whether or
 * not each has a cell: what is left out leaves its room as surface, and no cell takes it. A cell
 * with no row to owe it is one. Within a pixel square and a millionth of the plot, for rounding.
 */
export function areasOff(scene: Scene, rows: readonly Given[]): string[] {
	const cells = cellsOf(scene);
	const values = cells.map((cell) => owed(cell, rows, scene));
	const total = rows.reduce((sum, row) => sum + (sized(row) ? (row.value ?? 0) : 0), 0);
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

/**
 * The room a treemap leaves where Other would be laid, last, at the plot's bottom right: from
 * the cells along the plot's foot to its right edge, and from the cells along its right edge to
 * its foot, each cell with its half gap given back. None when the cells fill the plot.
 */
function roomLeft(scene: Scene, cells: readonly Drawn[]): { width: number; height: number } {
	const { plot } = scene;
	const right = plot.x + plot.width;
	const foot = plot.y + plot.height;
	const half = PARTING / 2;
	const along = cells.filter(({ box }) => box.bottom + half >= foot - 0.01);
	const down = cells.filter(({ box }) => box.right + half >= right - 0.01);
	return {
		width: right - Math.max(plot.x, ...along.map(({ box }) => box.right + half)),
		height: foot - Math.max(plot.y, ...down.map(({ box }) => box.bottom + half)),
	};
}

/**
 * Whether a treemap leaves room in its plot anywhere but the one box Other would take, or leaves
 * parts out as too small where an Other cell of them, in that box, could be found: parts are
 * left out only when even together they are too small to find, and every other part's cell is
 * at its share of the whole, so what is left out leaves its room as surface. A chart of no cells
 * owes nothing.
 */
export function leftWithRoom(scene: Scene, rows: readonly Given[]): string[] {
	const cells = cellsOf(scene);
	if (cells.length === 0) return [];
	const room = roomLeft(scene, cells);
	const plot = scene.plot.width * scene.plot.height;
	const covered = cells.reduce((sum, cell) => sum + outer(cell.box), 0);
	const apart = Math.abs(plot - covered - room.width * room.height) > 1 + plot * 1e-6;
	const findable = Math.min(room.width, room.height) - PARTING >= FINDABLE_PX + 0.01;
	const size = `${String(room.width)} by ${String(room.height)}`;
	return [
		...(apart ? [`room left apart from the corner's ${size}`] : []),
		...(smallOf(scene, rows) > 0 && findable
			? [`parts left out with room for Other: ${size}`]
			: []),
	];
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

/**
 * Every word of a cell (a name, a value, a share) not clear inside a cell of its own key. A
 * chart of no cells writes no word of a cell: with no part above zero, it names its rows as a
 * parts chart does, whose laws hold them.
 */
export function wordsAstray(scene: Scene, measure: TextMeasurer): string[] {
	const cells = cellsOf(scene);
	if (cells.length === 0) return [];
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
 * Whether the cells drawn under a row's key (a host's own Other too), and the rows the scene
 * names as left out, are exactly the rows given: each key as often as it was given. Other of
 * the chart's own folding stands for rows, not one, and is keyed as no row is.
 */
function accounted(scene: Scene, rows: readonly Given[]): boolean {
	const keys = new Set(rows.map((row) => keyOf(row)));
	const drawn = cellsOf(scene)
		.map((cell) => cell.key)
		.filter((key) => keys.has(key));
	const named = [...drawn, ...leftKeys(scene)].toSorted();
	const given = rows.map((row) => keyOf(row)).toSorted();
	return JSON.stringify(named) === JSON.stringify(given);
}

/** The rows above zero a scene names as left out: what its Other cell holds, or what is too small to draw. */
const sizedLeft = (scene: Scene, rows: readonly Given[]) => {
	const left = leftKeys(scene);
	return rows.filter((row) => sized(row) && left.includes(keyOf(row)));
};

/** The rows a scene's grey Other cell holds: none when it draws no Other. */
export const heldOf = (scene: Scene, rows: readonly Given[]): Given[] =>
	cellsOf(scene).flatMap((cell) => (cell.fill === OTHER ? heldBy(cell, rows, scene) : []));

/**
 * Whether a grey Other cell holds what it may: two rows or more, or one alone only when that
 * one is the host's own Other (drawn under its own name). Other of one part of the chart's own
 * folding is that part's cell under another name.
 */
export function otherAlone(scene: Scene, rows: readonly Given[]): boolean {
	const held = heldOf(scene, rows);
	const [one] = held;
	return held.length === 1 && one !== undefined && !otherGiven(one);
}

/**
 * The rows that are Other as a host says, above zero, drawn as a cell of their own (not grey):
 * a host's Other is drawn in the one grey Other cell, or named as left out.
 */
export const otherApart = (scene: Scene, rows: readonly Given[]) => {
	const own = new Set(ownCells(scene));
	return rows.filter((row) => sized(row) && otherGiven(row) && own.has(keyOf(row)));
};

/** Whether a scene's grey Other cell is laid anywhere but last, after every cell of a row. */
export const otherNotLast = (scene: Scene) => {
	const cells = cellsOf(scene);
	const at = cells.findIndex((cell) => cell.fill === OTHER);
	return at !== -1 && at !== cells.length - 1;
};

/**
 * Every row given the reader's table does not carry exactly once: as a cell's stop, as a row it
 * carries with no mark (`hover.unseen`), or held by a grey Other cell, whose stop names what
 * it holds. A chart that is its header and its words says its rows in its summary.
 */
export function unread(scene: Scene, rows: readonly Given[]): string[] {
	if (pastWords(scene).length === 0) return [];
	const stops = new Set(stopsOf(scene).map((stop) => stop.key));
	const unseen = new Set((scene.hover?.unseen ?? []).map((row) => row.key));
	const held = new Set(heldOf(scene, rows).map((row) => keyOf(row)));
	return rows.flatMap((row) => {
		const key = keyOf(row);
		const places = [stops.has(key), unseen.has(key), held.has(key) && !stops.has(key)];
		return places.filter(Boolean).length === 1 ? [] : [key];
	});
}

/** How many rows above zero a scene leaves out as too small to draw: those left out with no Other to hold them. */
export const smallOf = (scene: Scene, rows: readonly Given[]) =>
	othersIn(scene) > 0 ? 0 : sizedLeft(scene, rows).length;

/**
 * Whether a part left out as too small is larger than a part with a cell of its own (rows keyed
 * apart): the smallest are left out, never one larger than a part that is drawn. A host's own
 * Other is no part of its own, and is left out with them when it is too small to find.
 */
export function smallOff(scene: Scene, rows: readonly Given[]): boolean {
	if (othersIn(scene) > 0) return false;
	const drawn = cellsOf(scene).map((cell) => valueAt(rows, cell.key) ?? 0);
	const left = sizedLeft(scene, rows)
		.filter((row) => !otherGiven(row))
		.map((row) => row.value ?? 0);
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

/**
 * How many lines a scene of cells draws under its plot (two where its names take two): none for
 * a chart of no cells, whose muted line says why it has none, or whose rows name its parts.
 */
export const footLines = (scene: Scene) => (cellsIn(scene) ? of(scene, "more", "text").length : 0);

/** A name's words with each run of spaces as one: a name broken over lines is broken at its spaces. */
const spaced = (text: string) => text.replaceAll(/ +/gu, " ");

/** What Other's name may say, whole: its name, or its name and how many parts it holds. */
const OTHER_NAME = /^Other(?: \(\d+\))?$/u;

/** Some text with every character that means something in a pattern taken as itself. */
const literal = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/**
 * What the grey Other cell's name may say, whole: the chart's own Other, and how many parts it
 * holds; or, keyed by a host's own Other row, that row's name, or that name set apart from how
 * many more it took ("Other +3").
 */
function otherName(key: string, rows: readonly Given[]): RegExp {
	const host = rows.find((row) => keyOf(row) === key);
	if (host === undefined) return OTHER_NAME;
	const name = literal(spaced(host.label).trim());
	return new RegExp(`^(?:${name}|\u2068\\s*${name}\\s*\u2069\\s*\\+\\d+)$`, "u");
}

/** The whole name some lines of a cell write: the name a cut line keeps, else the lines read together. */
const wholeName = (lines: readonly TextNode[]) =>
	lines.find((node) => node.full !== undefined)?.full ?? lines.map((node) => node.text).join(" ");

/**
 * Every name written in a cell that is no row's: a line of a name is a run of its words, and a
 * name cut keeps the whole of its row's name as its title. The grey Other cell's lines, read
 * together (or its whole name, when it was cut), are its name ("Other", a host's own Other's)
 * or its name and how many parts it holds ("Other (14)", "Other +3"). A chart of no cells names
 * its rows as a parts chart does, whose laws hold them.
 */
export function namesOff(scene: Scene, rows: readonly Given[]): string[] {
	if (cellsOf(scene).length === 0) return [];
	const labels = rows.map((row) => row.label);
	const ofRow = (text: string) => labels.some((label) => spaced(label).includes(text));
	const grey = cellsOf(scene).find((cell) => cell.fill === OTHER)?.key;
	const names = of(scene, "name", "text");
	const other = names.filter((node) => grey !== undefined && node.key === grey);
	const whole = spaced(wholeName(other)).trim();
	const otherOff =
		grey === undefined || other.length === 0 || otherName(grey, rows).test(whole) ? [] : [whole];
	return [
		...otherOff,
		...names.flatMap((node) => {
			if (grey !== undefined && node.key === grey) return [];
			const owned = node.full === undefined ? ofRow(node.text) : labels.includes(node.full);
			return owned ? [] : [node.full ?? node.text];
		}),
	];
}
