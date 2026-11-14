import {
	canonical,
	type DrillItemsView,
	distinctQuery,
	isMark,
	itemsShape,
	type LineSemantics,
	type Primitive,
	population,
	type RecordColumn,
	recordColumns,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { sha256 } from "./cache";
import { running } from "./drill-context";
import type { Opened } from "./drill-open";
import { type Execution, execute, type Page, readPage } from "./execute";

const ITEMS_LIMIT = 50;

/** An item's stable id: its key's value (its values, for a key of more than one column), or, when the model hides keys, a digest of it. */
async function itemId(source: string, key: readonly Primitive[], hide: boolean): Promise<string> {
	if (hide) return (await sha256(canonical({ source, key }))).slice(0, 32);
	return key.length === 1 ? String(key[0]) : JSON.stringify(key);
}

/** A page of records as items: each with its source, id, key (unless hidden) and values. */
async function itemsOf(x: Execution, page: Page) {
	const { columns, rows, keys = [], next } = await readPage(x, page);
	const { source } = x.query;
	const def = x.rt.options.model.sources[source];
	const hide = def?.records?.key === "hide";
	const names = def?.key ?? [];
	const items = await Promise.all(
		rows.map(async (row, r) => {
			const key = keys[r] ?? [];
			return {
				source,
				id: await itemId(source, key, hide),
				...(hide ? {} : { key: Object.fromEntries(names.map((n, i) => [n, key[i] ?? null])) }),
				values: Object.fromEntries(columns.map((c, i) => [c.member, row[i] ?? null])),
			};
		}),
	);
	return { source, columns, items, ...(next === undefined ? {} : { next }) };
}

/** A distinct count's items: its distinct values, one each with its row count. */
async function distinctItems(o: Opened, rows: WireQuery, field: string): Promise<DrillItemsView> {
	const { model } = o.x.rt.options;
	const source = rows.source;
	const query = distinctQuery(model, rows, field);
	const answer = query === undefined ? undefined : await execute(running(o.x, query));
	const [column] = recordColumns(model, source, [field]);
	const columns: RecordColumn[] = [
		...(column === undefined ? [] : [column]),
		{ member: "count", label: "Rows", type: "int" },
	];
	const items = (answer?.rows ?? []).flatMap((row) => {
		const [value = null, count = null] = row;
		if (isMark(value) || isMark(count)) return [];
		return [{ source, id: JSON.stringify(value), values: { [field]: value, count } }];
	});
	return { by: "items", source, columns, items, value: field, sort: "count" };
}

/**
 * A page of a drill's Items, as its line's kind reads them (Rules, section 2): the rows of its
 * population (a count's own rows, a sum's with the summed field, an average's or percentile's
 * rows with a value sorted by it, a ratio's denominator rows), or a distinct count's values.
 */
export async function drillItems(
	o: Opened,
	set: WireQuery,
	line: LineSemantics,
	page: { after?: string; limit?: number },
): Promise<DrillItemsView> {
	const { model } = o.x.rt.options;
	const rows = population(model, set, o.drill);
	if (line.semantics === "distinct" && line.value !== undefined)
		return distinctItems(o, rows, line.value);
	const shape = itemsShape(model, set, o.drill, line);
	const after = page.after === undefined ? {} : { after: page.after };
	const { title, badge, ...readShape } = shape;
	const read = await itemsOf(running(o.x, rows), {
		limit: page.limit ?? ITEMS_LIMIT,
		shape: readShape,
		...after,
	});
	return {
		by: "items",
		...read,
		...(title === undefined ? {} : { title }),
		...(badge === undefined ? {} : { badge }),
		...(line.value === undefined ? {} : { value: line.value }),
		sort: line.ranked === true ? "value" : "records",
	};
}
