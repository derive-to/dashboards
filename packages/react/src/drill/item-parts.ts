import type { Cell, DrillItem, DrillItemsView, ItemColumn } from "@derive-to/dashboards-core";
import { formatCell, formatInstantAt } from "../format";
import type { CellFormat, Messages } from "../messages";
import type { RowContent } from "../RowBody";

type Format = CellFormat & { messages: Messages };

/** A column's own format for a cell: its type, its unit (a currency) and its time zone. */
export const columnShape = (c: ItemColumn) => ({
	type: c.type,
	...(c.unit === undefined ? {} : { unit: c.unit }),
	...(c.format?.unit === undefined ? {} : { unit: c.format.unit }),
});

/**
 * One value as a list shows it, labelled so a row reads on its own: a time as "Created Nov 9" in
 * the dashboard's zone, a number with its unit and label, a true field by its name.
 */
function valueText(cell: Cell, column: ItemColumn, format: Format): string | undefined {
	if (cell === null || cell === "") return undefined;
	if (column.type === "time" && typeof cell === "string")
		return `${column.label} ${formatInstantAt(cell, "day", format.locale, format.timeZone)}`;
	if (typeof cell === "boolean") return cell ? column.label : undefined;
	const text = formatCell(cell, columnShape(column), format);
	return typeof cell === "string" ? text : `${column.label} ${text}`;
}

/** What a list row shows of an item: its title, up to three other values, its badge. */
export type ItemParts = Pick<RowContent, "title" | "meta" | "badge">;

/** An item's own name when no field names it: its id when its key is shown, else its place. */
const untitled = (item: DrillItem, n: number, noun: string | undefined, format: Format) =>
	format.messages.drillUntitled(item.key === undefined ? n : item.id, noun);

/** An item's parts for a list, by the view's title and badge fields (Rules, section 7). */
export function itemParts(
	view: DrillItemsView,
	item: DrillItem,
	row: { n: number; noun?: string | undefined },
	format: Format,
): ItemParts {
	const text = (c: ItemColumn) => valueText(item.values[c.member] ?? null, c, format);
	const titled = view.columns.find((c) => c.member === view.title);
	const named = titled === undefined ? null : (item.values[titled.member] ?? null);
	const title =
		titled === undefined || named === null || named === ""
			? untitled(item, row.n, row.noun, format)
			: formatCell(named, columnShape(titled), format);
	const badgeColumn = view.columns.find((c) => c.member === view.badge?.member);
	const fixed = new Set(view.fixed ?? []);
	// The line's own value (a sum's, an average's) always shows, before the other fields.
	const meta = view.columns
		.filter(
			(c) =>
				c !== titled &&
				c !== badgeColumn &&
				c.member !== view.numerator?.flag &&
				!fixed.has(c.member),
		)
		.toSorted((a, b) => Number(b.member === view.value) - Number(a.member === view.value))
		.flatMap((c) => text(c) ?? [])
		.slice(0, 3);
	const badge = badgeOf(view, item, badgeColumn);
	return badge === undefined ? { title, meta } : { title, meta, badge };
}

/** A ratio's numerator name, on a row its numerator counts. */
function numeratorBadge(view: DrillItemsView, item: DrillItem) {
	const { numerator } = view;
	if (numerator?.flag === undefined || item.values[numerator.flag] !== true) return;
	return { text: numerator.label, tone: "positive" };
}

/** An item's badge: a ratio's numerator name on a row it counts, else its badge field's value. */
function badgeOf(view: DrillItemsView, item: DrillItem, column: ItemColumn | undefined) {
	const counted = numeratorBadge(view, item);
	if (counted !== undefined) return counted;
	const value = item.values[column?.member ?? ""];
	if (typeof value !== "string" || value === "") return;
	const tone = view.badge?.tones?.[value];
	return { text: value, ...(tone === undefined ? {} : { tone }) };
}

const MODE_KEY = "dd-items-mode:";

/** The viewer's own choice of list or table for a source, kept in this browser only. */
export function readMode(source: string): "list" | "table" {
	try {
		return globalThis.localStorage?.getItem(`${MODE_KEY}${source}`) === "table" ? "table" : "list";
	} catch {
		return "list";
	}
}

export function writeMode(source: string, mode: "list" | "table"): void {
	try {
		globalThis.localStorage?.setItem(`${MODE_KEY}${source}`, mode);
	} catch {
		// A browser that keeps nothing (a private window) still shows the choice until reload.
	}
}
