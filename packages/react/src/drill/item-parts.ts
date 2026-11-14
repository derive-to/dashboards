import type { Cell, DrillItem, DrillItemsView, RecordColumn } from "@derive-to/dashboards-core";
import { formatCell } from "../format";
import type { CellFormat, Messages } from "../messages";

/** A time as a short date for a list: "Nov 11". */
function shortDate(text: string, locale?: string): string {
	const date = new Date(text.replace(/(\.\d{3})\d+/u, "$1"));
	if (Number.isNaN(date.getTime())) return text;
	return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(date);
}

/** One value as a list shows it: a date short, a boolean as its field's name when true. */
function valueText(
	cell: Cell,
	column: RecordColumn,
	format: CellFormat & { messages: Messages },
): string | undefined {
	if (cell === null || cell === "") return undefined;
	if (column.type === "time" && typeof cell === "string") return shortDate(cell, format.locale);
	if (typeof cell === "boolean") return cell ? column.label : undefined;
	return formatCell(cell, { type: column.type }, format);
}

/** What a list row shows of an item: its title, up to three other values, its badge. */
export type ItemParts = { title: string; meta: string[]; badge?: { text: string; tone?: string } };

/** An item's parts for a list, by the view's title and badge fields (Rules, section 7). */
export function itemParts(
	view: DrillItemsView,
	item: DrillItem,
	row: { n: number; noun?: string | undefined },
	format: CellFormat & { messages: Messages },
): ItemParts {
	const text = (c: RecordColumn) => valueText(item.values[c.member] ?? null, c, format);
	const titled = view.columns.find((c) => c.member === view.title);
	const title =
		(titled === undefined ? undefined : text(titled)) ??
		format.messages.drillUntitled(row.n, row.noun);
	const badgeColumn = view.columns.find((c) => c.member === view.badge?.member);
	// The line's own value (a sum's, an average's) always shows, before the other fields.
	const meta = view.columns
		.filter((c) => c !== titled && c !== badgeColumn && c.member !== view.numerator?.flag)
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
function badgeOf(view: DrillItemsView, item: DrillItem, column: RecordColumn | undefined) {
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
