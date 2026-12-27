import { extOfWidget } from "./ext";
import { compact, freeSpot, GRID_COLUMNS, overlaps, placeItem } from "./layout";
import { readingOrder } from "./stacked";
import type { CommandBody, Doc, LayoutItem, Tab, TabId, WidgetId } from "./types";

/**
 * Arranging more than one tile at a time: rows moved, widened and shared, tiles taken to another
 * tab or copied, a whole tab laid out again. Each is a layout made from a layout, sent as one
 * `tab.arrange`, so it is one step to undo and an editor's preview is what the server saves.
 */

type Size = { w: number; h: number };
type Layout = readonly LayoutItem[];

const bottomOf = (layout: Layout) => Math.max(0, ...layout.map((i) => i.y + i.h));
const topOf = (layout: Layout) => Math.min(...layout.map((i) => i.y));

/** Whether two bands of tiles hold parts of one row its host named (`LayoutItem.row`). */
const sameName = (a: Layout, b: Layout) =>
	a.some((i) => i.row !== undefined && b.some((j) => j.row === i.row));

/**
 * A layout's rows, top to bottom: the tiles no straight line across the page parts. Tiles that
 * share a `row` name are one row even where a line would part them.
 */
export function layoutRows(layout: Layout): LayoutItem[][] {
	const rows: LayoutItem[][] = [];
	for (const item of readingOrder(layout)) {
		const last = rows.at(-1);
		if (last !== undefined && (item.y < bottomOf(last) || sameName(last, [item]))) last.push(item);
		else rows.push([item]);
	}
	return rows;
}

/** Rows laid one under another, in the order given, each as it is inside. */
function stacked(rows: readonly Layout[]): LayoutItem[] {
	let y = 0;
	return rows.flatMap((row) => {
		const top = topOf(row);
		const at = y;
		y += bottomOf(row) - top;
		return row.map((item) => ({ ...item, y: at + item.y - top }));
	});
}

const holds = (row: Layout, ids: ReadonlySet<WidgetId>) => row.some((i) => ids.has(i.widget));

/** The rows these widgets are on, moved one row up (-1) or down (1) together, past the row next to them. */
export function rowsMoved(layout: Layout, widgets: readonly WidgetId[], by: -1 | 1): LayoutItem[] {
	const ids = new Set(widgets);
	const rows = layoutRows(layout);
	if (by > 0) rows.reverse();
	for (let i = 1; i < rows.length; i += 1) {
		const [before, row] = [rows[i - 1], rows[i]];
		if (before === undefined || row === undefined || !holds(row, ids) || holds(before, ids))
			continue;
		[rows[i - 1], rows[i]] = [row, before];
	}
	return stacked(by > 0 ? rows.toReversed() : rows);
}

/** The row a widget is on, put before the row numbered `to` as they are now. */
export function rowPlaced(layout: Layout, widget: WidgetId, to: number): LayoutItem[] {
	const rows = layoutRows(layout);
	const from = rows.findIndex((row) => holds(row, new Set([widget])));
	const row = rows[from];
	if (row === undefined) return [...layout];
	const rest = rows.filter((_row, i) => i !== from);
	return stacked(rest.toSpliced(to > from ? to - 1 : to, 0, row));
}

/** A row's tiles left to right, where each is beside the others and none is stacked on another. */
function sideBySide(layout: Layout, widget: WidgetId): LayoutItem[] | undefined {
	const row = layoutRows(layout).find((r) => holds(r, new Set([widget])));
	const order = row?.toSorted((a, b) => a.x - b.x) ?? [];
	const apart = order.every(
		(item, i) => i === 0 || (order[i - 1]?.x ?? 0) + (order[i - 1]?.w ?? 0) <= item.x,
	);
	return order.length > 0 && apart ? order : undefined;
}

/** Tiles across the whole width, alike but for the columns that do not divide: the first have those. */
function shared(tiles: Layout): LayoutItem[] {
	const w = Math.floor(GRID_COLUMNS / tiles.length);
	const over = GRID_COLUMNS - w * tiles.length;
	return tiles.map((item, i) => ({
		...item,
		x: w * i + Math.min(i, over),
		w: w + (i < over ? 1 : 0),
	}));
}

const replaced = (layout: Layout, by: Layout) => {
	const at = new Map(by.map((item) => [item.widget, item]));
	return layout.map((item) => at.get(item.widget) ?? item);
};

/** The tiles of a widget's row made equally wide; undefined where one of them is stacked on another. */
export function rowEvened(layout: Layout, widget: WidgetId): LayoutItem[] | undefined {
	const row = sideBySide(layout, widget);
	return row === undefined || row.length > GRID_COLUMNS ? undefined : replaced(layout, shared(row));
}

/**
 * A tile put under the one beside it, in that one's column, and the row shared out evenly by the
 * columns left. Undefined where nothing stands on that side, or the row is not side by side.
 */
export function stackedUnder(
	layout: Layout,
	widget: WidgetId,
	side: "left" | "right",
): LayoutItem[] | undefined {
	const row = sideBySide(layout, widget) ?? [];
	const at = row.findIndex((i) => i.widget === widget);
	const item = row[at];
	const onto = row[side === "left" ? at - 1 : at + 1];
	if (item === undefined || onto === undefined) return undefined;
	const columns = shared(row.filter((i) => i !== item));
	const over = columns.find((i) => i.widget === onto.widget) ?? onto;
	const under = { ...item, x: over.x, w: over.w, y: over.y + over.h };
	return stacked(
		layoutRows(layout).map((r) => (holds(r, new Set([widget])) ? [...columns, under] : r)),
	);
}

/**
 * A tile dropped at the side of another: it joins that one's row, as tall as it, and the row is
 * shared out evenly. Undefined where that row is not side by side, or a tile would be narrower
 * than `least` says it reads at.
 */
export function placedBeside(
	layout: Layout,
	item: LayoutItem,
	at: { target: WidgetId; side: "left" | "right" },
	least: (widget: WidgetId) => Size,
): LayoutItem[] | undefined {
	const rest = compact(layout.filter((i) => i.widget !== item.widget));
	const row = sideBySide(rest, at.target);
	const target = row?.find((i) => i.widget === at.target);
	if (row === undefined || target === undefined || item.widget === at.target) return undefined;
	const joined = { ...item, y: target.y, h: target.h };
	const row2 = shared(
		row.toSpliced(row.indexOf(target) + (at.side === "right" ? 1 : 0), 0, joined),
	);
	if (row2.some((i) => i.w < least(i.widget).w)) return undefined;
	return [...replaced(rest, row2), ...row2.filter((i) => i.widget === item.widget)];
}

/**
 * A tile made wider or narrower by the edge it shares with the ones beside it, which give or
 * take what it changes by. Undefined where nothing is at that edge, one there also stands beside
 * another tile, one would be narrower than it reads at, or it would grow over a tile past the edge.
 */
export function edgeMoved(
	layout: Layout,
	item: LayoutItem,
	least: (widget: WidgetId) => Size,
): LayoutItem[] | undefined {
	const from = layout.find((i) => i.widget === item.widget);
	if (from === undefined || from.x !== item.x || from.w === item.w) return undefined;
	const by = item.w - from.w;
	const beside = layout.filter(
		(i) => i.x === from.x + from.w && i.y < from.y + from.h && from.y < i.y + i.h,
	);
	const within = beside.every((i) => i.y >= from.y && i.y + i.h <= from.y + from.h);
	const wide = beside.every((i) => i.w - by >= Math.min(least(i.widget).w, i.w));
	if (beside.length === 0 || !within || !wide || item.w < 1) return undefined;
	const moved = beside.map((i) => ({ ...i, x: i.x + by, w: i.w - by }));
	const next = replaced(layout, [{ ...from, w: item.w }, ...moved]);
	if (!layoutHolds(next)) return undefined;
	return item.h === from.h ? next : placeItem(next, { ...item, y: from.y });
}

/** A tile at a width: from where it is, or as far left as it must be to fit. */
export function widened(layout: Layout, widget: WidgetId, w: number): LayoutItem[] {
	const item = layout.find((i) => i.widget === widget);
	return item === undefined
		? [...layout]
		: placeItem(layout, { ...item, w, x: Math.min(item.x, GRID_COLUMNS - w) });
}

/** Tiles put in rows of their own under the row a widget is on, or at the end where it is on none. */
export function insertedBelow(
	layout: Layout,
	widget: WidgetId | undefined,
	block: Layout,
): LayoutItem[] {
	const rows = layoutRows(layout);
	const at = rows.findIndex((row) => widget !== undefined && holds(row, new Set([widget])));
	return stacked(rows.toSpliced(at === -1 ? rows.length : at + 1, 0, [...block]));
}

/** Tiles in reading order, each as wide as it is, as many on a row as fit. */
export function flowed(layout: Layout): LayoutItem[] {
	let [x, y, h] = [0, 0, 0];
	return readingOrder(layout).map((item) => {
		if (x + item.w > GRID_COLUMNS) [x, y, h] = [0, y + h, 0];
		const at = { ...item, x, y };
		[x, h] = [x + item.w, Math.max(h, item.h)];
		return at;
	});
}

/** Tiles in so many equal columns, each under the shortest; a full-width tile starts them again. */
export function inColumns(layout: Layout, columns: 2 | 3 | 4): LayoutItem[] {
	const w = GRID_COLUMNS / columns;
	let ends = Array.from({ length: columns }, () => 0);
	return readingOrder(layout).map((item) => {
		const y = Math.max(...ends);
		if (item.w === GRID_COLUMNS) {
			ends = ends.map(() => y + item.h);
			return { ...item, x: 0, y };
		}
		const column = ends.indexOf(Math.min(...ends));
		const at = { ...item, x: column * w, y: ends[column] ?? 0, w };
		ends = ends.with(column, at.y + item.h);
		return at;
	});
}

const same = (a: LayoutItem | undefined, b: LayoutItem) =>
	a !== undefined && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.row === b.row;

/**
 * The command that gives a tab a layout, or none where it has it. It names only the tiles that
 * moved or are new to it: another person's move of any other stays.
 */
export function arrangeCommands(tab: Tab, layout: Layout | undefined): CommandBody[] {
	if (layout === undefined) return [];
	const was = new Map(tab.layout.map((item) => [item.widget, item]));
	const moved = layout.filter((item) => !same(was.get(item.widget), item));
	return moved.length === 0 ? [] : [{ type: "tab.arrange", id: tab.id, layout: moved }];
}

/** The items of these widgets on a tab, in reading order and closed up, as they stand to each other. */
const blockOf = (tab: Tab, widgets: readonly WidgetId[]) =>
	compact(readingOrder(tab.layout.filter((item) => widgets.includes(item.widget))));

/** Widgets taken to another tab: one in its first free spot, several under what is there, as they stood. */
export function toTabCommands(
	doc: Doc,
	from: TabId,
	widgets: readonly WidgetId[],
	to: TabId,
): CommandBody[] {
	const [source, target] = [from, to].map((id) => doc.tabs.find((tab) => tab.id === id));
	if (source === undefined || target === undefined || source === target) return [];
	const block = blockOf(source, widgets);
	const [only, more] = block;
	if (only === undefined) return [];
	const bottom = bottomOf(target.layout);
	const placed =
		more === undefined
			? [{ ...only, ...freeSpot(target.layout, only) }]
			: block.map((item) => ({ ...item, y: bottom + item.y }));
	return arrangeCommands(target, [...target.layout, ...placed]);
}

/** Widgets copied under the last of them, with what each app keeps about them; `ids` names the copies. */
export function duplicateCommands(
	doc: Doc,
	tab: Tab,
	ids: ReadonlyMap<WidgetId, WidgetId>,
): CommandBody[] {
	const block = blockOf(tab, [...ids.keys()]);
	const last = readingOrder(tab.layout).findLast((item) => ids.has(item.widget));
	const copies = block.map((item) => ({ ...item, widget: ids.get(item.widget) ?? item.widget }));
	const added = block.flatMap((item): CommandBody[] => {
		const [widget, id] = [doc.widgets[item.widget], ids.get(item.widget)];
		if (widget === undefined || id === undefined) return [];
		const { widget: _was, ...at } = item;
		return [
			{ type: "widget.add", tab: tab.id, id, widget, at },
			...extOfWidget(doc, item.widget).map(
				({ app, v, value }): CommandBody => ({
					type: "ext.set",
					app,
					v,
					edit: { in: "widgets", set: { [id]: value } },
				}),
			),
		];
	});
	return added.length === 0
		? []
		: [...added, ...arrangeCommands(tab, insertedBelow(tab.layout, last?.widget, copies))];
}

/** Whether a layout is one a tab can hold as it is: inside the grid, and no tile over another. */
export const layoutHolds = (layout: Layout) =>
	layout.every(
		(a, i) =>
			a.x >= 0 &&
			a.y >= 0 &&
			a.w >= 1 &&
			a.x + a.w <= GRID_COLUMNS &&
			layout.slice(i + 1).every((b) => !overlaps(a, b)),
	);
