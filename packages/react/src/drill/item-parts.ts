import type { Cell, DrillItem, DrillItemsView, ItemColumn } from "@derive-to/dashboards-core";
import { formatCell, formatInstantAt } from "../format";
import type { CellFormat, Messages } from "../messages";
import type { RowContent } from "../RowBody";

type Format = CellFormat & { messages: Messages };

/** A column's own format for a cell: its type, its unit (a currency), and its values' names. */
export const columnShape = (c: ItemColumn) => ({
	type: c.type,
	...(c.unit === undefined ? {} : { unit: c.unit }),
	...(c.format?.unit === undefined ? {} : { unit: c.format.unit }),
	...(c.labels === undefined ? {} : { labels: c.labels }),
});

/**
 * One value as a list shows it, labelled so a row reads on its own: a time as "Created Nov 9" in
 * the dashboard's zone, a number with its unit and label, a true field by its name.
 */
function fieldMeta(cell: Cell, column: ItemColumn, value: string, format: Format) {
	if (typeof cell === "boolean") return column.label;
	if (typeof cell !== "string") return `${column.label} ${value}`;
	if (column.type !== "time") return value;
	return `${column.label} ${formatInstantAt(cell, "day", format.locale, format.timeZone)}`;
}

/** What a list row shows of an item: its title, up to three other values, its badge. */
export type ItemParts = Pick<RowContent, "title" | "meta" | "badge">;

/** An item's own name when no field names it: its id when its key is shown, else its place. */
const untitled = (item: DrillItem, n: number, noun: string | undefined, format: Format) =>
	format.messages.drillUntitled(item.key === undefined ? n : item.id, noun);

type RowAt = { n: number; noun?: string | undefined; date?: string | undefined };

export function itemTitle(
	titled: ItemColumn | undefined,
	item: DrillItem,
	row: RowAt,
	format: Format,
) {
	const named = titled === undefined ? null : (item.values[titled.member] ?? null);
	return titled === undefined || named === null || named === ""
		? untitled(item, row.n, row.noun, format)
		: formatCell(named, columnShape(titled), format);
}

/** The measure is the most informative field. The remaining fields follow the Records column order. */
function detailColumns(view: DrillItemsView, date?: string) {
	const excluded = new Set([
		view.title,
		view.badge?.member,
		view.numerator?.flag,
		date,
		...(view.fixed ?? []),
	]);
	return view.columns
		.filter((column) => !excluded.has(column.member))
		.toSorted((a, b) => Number(b.member === view.value) - Number(a.member === view.value));
}

/** The compact record list compares the same field on every row, including where it is missing. */
export function recordField(view: DrillItemsView) {
	return detailColumns(view, sortDate(view)?.member)[0];
}

export function recordParts(view: DrillItemsView, item: DrillItem, row: RowAt, format: Format) {
	const titled = view.columns.find((c) => c.member === view.title);
	const title = itemTitle(titled, item, row, format);
	const badge = badgeOf(
		view,
		item,
		view.columns.find((c) => c.member === view.badge?.member),
	);
	return { title, ...(badge ? { badge } : {}), ...dateOf(row.date, titled, item, format) };
}

/** Additional values for hosts that supply their own record renderer. */
export function itemParts(
	view: DrillItemsView,
	item: DrillItem,
	row: RowAt,
	format: Format,
): ItemParts {
	const meta = detailColumns(view)
		.flatMap((c) => {
			const cell = item.values[c.member];
			if (cell === null || cell === undefined || cell === "" || cell === false) return [];
			return [fieldMeta(cell, c, formatCell(cell, columnShape(c), format), format)];
		})
		.slice(0, 3);
	return { ...recordParts(view, item, row, format), meta };
}

/** Only a visible time field can supply the date alongside a record name. */
export function sortDate(view: DrillItemsView) {
	const sorted = view.sorted;
	if (sorted?.time !== true || sorted.member === view.title) return;
	return view.columns.find((c) => c.member === sorted.member && c.type === "time");
}

/** The sort date beside a record title, unless the title already gives it. */
function dateOf(
	member: string | undefined,
	titled: ItemColumn | undefined,
	item: DrillItem,
	format: Format,
) {
	const value = member === undefined || member === titled?.member ? undefined : item.values[member];
	return typeof value === "string" ? { value: formatCell(value, { type: "time" }, format) } : {};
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
