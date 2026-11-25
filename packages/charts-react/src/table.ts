import type {
	HoverColumn,
	HoverItem,
	HoverStop,
	Scene,
	UnseenRow,
} from "@derive-to/dashboards-charts";

// A chart in words, as a table: the one description the hidden table and the live text both
// read, so the two say the same values in the same columns. It is made from the scene's own
// hover stops, so every kind of chart has one, and it says what the tooltips say. After them
// come the things the chart was given and drew no mark for (a part of a whole with no value),
// each saying why where its share would be, as the picture names them under it.
//
// A row is made only when it is read. A chart over time of 10,000 buckets has a table of
// 10,000 rows, and a screen reader is shown one page of it at a time (`reader-page.tsx`): the
// page reads its rows, and a stop's values are written then (`lazyStop` in the charts), never
// for the whole table at once, and never again for a scene already read.

export type TableRow = HoverColumn & { cells: readonly (string | undefined)[] };

/** A chart's table: its columns, how many rows it has, and each row, made when read. */
export type Table = {
	heading?: string | undefined;
	/** A grid's words over its rows' names and over its columns', as its picture writes them. */
	down?: string | undefined;
	across?: string | undefined;
	columns: readonly HoverColumn[];
	size: number;
	row: (index: number) => TableRow | undefined;
};

/** An item's value and what it is read against. */
const cellText = (item: Pick<HoverItem, "value" | "aside">) =>
	item.aside === undefined ? item.value : `${item.value} (${item.aside})`;

/** A stop's title as a row's heading, with what is said beside it. */
const rowTitle = (stop: HoverStop) =>
	stop.note === undefined ? stop.title : `${stop.title} (${stop.note})`;

/**
 * The table's columns: the scene's own when it says them (every series of a chart over time,
 * one with no value too), else the items', in the order they first appear. An item's key says
 * what its value is of and is the same at every stop, so it is the item's column; the column
 * is headed by the label of its first item. No two items of a stop share a key, so a cell
 * holds one value.
 */
function columnsOf(hover: NonNullable<Scene["hover"]>): readonly HoverColumn[] {
	if (hover.columns !== undefined) return hover.columns;
	const columns = new Map<string, HoverColumn>();
	for (const item of hover.stops.flatMap((stop) => stop.items))
		if (!columns.has(item.key)) columns.set(item.key, { key: item.key, label: item.label });
	return [...columns.values()];
}

/** Rows made once each, the first time each is read. */
function rowsOnce(size: number, make: (index: number) => TableRow | undefined) {
	const made: (TableRow | undefined)[] = [];
	return (index: number) => {
		if (index >= 0 && index < size) made[index] ??= make(index);
		return made[index];
	};
}

/** A grid's table: its rows and columns are the matrix's, each cell one stop's one value. */
function matrixTable(
	hover: NonNullable<Scene["hover"]>,
	matrix: NonNullable<Scene["hover"]>["matrix"],
) {
	if (matrix === undefined) return;
	const byRow = new Map<number, HoverStop[]>();
	for (const stop of hover.stops) {
		if (stop.cell === undefined) continue;
		const list = byRow.get(stop.cell[0]);
		if (list === undefined) byRow.set(stop.cell[0], [stop]);
		else list.push(stop);
	}
	const row = (r: number): TableRow | undefined => {
		const head = matrix.rows[r];
		if (head === undefined) return undefined;
		const cells: (string | undefined)[] = [];
		for (const stop of byRow.get(r) ?? []) {
			const [item] = stop.items;
			if (stop.cell !== undefined && item !== undefined) cells[stop.cell[1]] = cellText(item);
		}
		// A series not drawn has no stops, and its values are written as the row is read.
		for (const c of matrix.columns.keys()) cells[c] ??= matrix.cell?.(r, c);
		return { ...head, cells };
	};
	return {
		columns: matrix.columns,
		heading: matrix.heading,
		down: matrix.down,
		across: matrix.across,
		size: matrix.rows.length,
		row: rowsOnce(matrix.rows.length, row),
	};
}

/** A row's cells: each item's text in its column's place, a column it has no item for left empty. */
function cellsOf(
	items: readonly Pick<HoverItem, "key" | "value" | "aside">[],
	slots: ReadonlyMap<string, number>,
) {
	const cells: (string | undefined)[] = [];
	for (const item of items) {
		const i = slots.get(item.key);
		if (i !== undefined) cells[i] = cellText(item);
	}
	return cells;
}

/**
 * A stop's cells: a column that does not apply to it (one `applies` leaves out) never written as
 * a value missing, but with why it has none where the stop says (`reasons`: a flow's start has
 * no source), else blank, as a flow's path has no share of all.
 */
function stopCells(
	stop: HoverStop,
	columns: readonly HoverColumn[],
	slots: ReadonlyMap<string, number>,
) {
	const cells = cellsOf(stop.items, slots);
	const { applies, reasons } = stop;
	if (applies === undefined) return cells;
	return columns.map((column, i) =>
		applies.includes(column.key) ? cells[i] : (reasons?.[column.key] ?? ""),
	);
}

/** The table of a scene: a grid's by its matrix, any other chart's a row per stop, then a row per thing it drew no mark for. */
function tableOf(scene: Scene): Table {
	const hover = scene.hover;
	if (hover === undefined)
		return { columns: [], size: 0, row: rowsOnce(0, () => ({ key: "", label: "", cells: [] })) };
	const matrix = matrixTable(hover, hover.matrix);
	if (matrix !== undefined) return matrix;
	const columns = columnsOf(hover);
	const slots = new Map(columns.map((c, i) => [c.key, i]));
	const unseen: readonly UnseenRow[] = hover.unseen ?? [];
	const { stops } = hover;
	const row = (index: number): TableRow | undefined => {
		const stop = stops[index];
		if (stop !== undefined)
			return { key: stop.key, label: rowTitle(stop), cells: stopCells(stop, columns, slots) };
		const none = unseen[index - stops.length];
		return none === undefined
			? undefined
			: { key: none.key, label: none.title, cells: cellsOf(none.items, slots) };
	};
	const size = stops.length + unseen.length;
	return { columns, size, row: rowsOnce(size, row) };
}

const TABLES = new WeakMap<Scene, Table>();

/** A scene's table, made once for the scene. */
export function readTable(scene: Scene): Table {
	const known = TABLES.get(scene);
	if (known !== undefined) return known;
	const table = tableOf(scene);
	TABLES.set(scene, table);
	return table;
}
