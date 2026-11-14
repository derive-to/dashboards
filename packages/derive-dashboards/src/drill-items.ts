import {
	type Cell,
	canonical,
	countQuery,
	type DrillItemsView,
	distinctQuery,
	flagCell,
	isMark,
	itemLink,
	itemsShape,
	type LineSemantics,
	type Primitive,
	population,
	type RecordColumn,
	type ResultColumn,
	recordColumns,
	storedCell,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { sha256 } from "./cache";
import { running } from "./drill-context";
import type { Opened } from "./drill-open";
import { lineValue } from "./drill-summary";
import { type Execution, execute, type Page, readPage } from "./execute";

const ITEMS_LIMIT = 50;

/** An item's stable id: its key's value (its values, for a key of more than one column), or, when the model hides keys, a digest of it. */
async function itemId(source: string, key: readonly Primitive[], hide: boolean): Promise<string> {
	if (hide) return (await sha256(canonical({ source, key }))).slice(0, 32);
	return key.length === 1 ? String(key[0]) : JSON.stringify(key);
}

/** How the line's own fields read: the value as the measure reads, the numerator flag by its name. */
type Reading = { line: LineSemantics; column: ResultColumn | undefined };

/** A column as a list shows it: the line's value labelled and typed as the line, the flag as its numerator. */
function columnOf(c: RecordColumn, r: Reading): RecordColumn {
	if (c.member === r.line.value && r.line.stored !== undefined && r.column !== undefined)
		return { member: c.member, label: r.column.label, type: r.column.type };
	if (c.member === r.line.numerator?.flag)
		return { member: c.member, label: r.line.numerator.label, type: "boolean" };
	return c;
}

/** A page of records as items: each with its source, id, key (unless hidden) and values. */
async function itemsOf(x: Execution, page: Page, r: Reading) {
	const read = await readPage(x, page);
	const { source } = x.query;
	const def = x.rt.options.model.sources[source];
	const hide = def?.records?.key === "hide";
	const names = def?.key ?? [];
	const keys = read.keys ?? [];
	const stored = r.line.stored;
	const cell = (member: string, v: Cell) => {
		if (member === r.line.numerator?.flag) return flagCell(v);
		return member === r.line.value && stored !== undefined ? storedCell(stored.numeric, v) : v;
	};
	const items = await Promise.all(
		read.rows.map(async (row, n) => {
			const key = keys[n] ?? [];
			const item = {
				source,
				id: await itemId(source, key, hide),
				...(hide ? {} : { key: Object.fromEntries(names.map((k, i) => [k, key[i] ?? null])) }),
				values: Object.fromEntries(
					read.columns.map((c, i) => [c.member, cell(c.member, row[i] ?? null)]),
				),
			};
			// The server's `itemLinks` answer where it opens, so a browser needs no copy of them.
			const link = itemLink(x.rt.options.itemLinks, item);
			return link === undefined ? item : { ...item, link };
		}),
	);
	const columns = read.columns.map((c) => columnOf(c, r));
	return { source, columns, items, ...(read.next === undefined ? {} : { next: read.next }) };
}

/** A distinct count's items: its distinct values, one each with its row count. */
async function distinctItems(o: Opened, rows: WireQuery, field: string): Promise<DrillItemsView> {
	const { model } = o.x.rt.options;
	const source = rows.source;
	const answer = await execute(running(o.x, distinctQuery(rows, field)));
	const [column] = recordColumns(model, source, [field]);
	const columns: RecordColumn[] = [
		...(column === undefined ? [] : [column]),
		{ member: "count", label: "Rows", type: "int" },
	];
	const items = answer.rows.flatMap((row) => {
		const [value = null, count = null] = row;
		if (isMark(value) || isMark(count)) return [];
		return [{ source, id: JSON.stringify(value), values: { [field]: value, count } }];
	});
	return { by: "items", source, columns, items, value: field, sort: "count" };
}

/** A ratio's numerator: its label and flag, how many rows it counts, and whether the list shows only those. */
async function numeratorOf(o: Opened, set: WireQuery, line: LineSemantics, only: boolean) {
	const numerator = line.numerator;
	if (numerator === undefined) return {};
	const { model } = o.x.rt.options;
	const counted = await execute(running(o.x, countQuery(population(model, set, o.drill, true))));
	return {
		numerator: {
			...numerator,
			count: lineValue(counted, "m1"),
			...(only ? { only: true as const } : {}),
		},
	};
}

/**
 * A page of a drill's Items, as its line's kind reads them (Rules, section 2): the rows of its
 * population (a count's own rows, a sum's with the summed field, an average's or percentile's
 * rows with a value sorted by it, a ratio's denominator rows, each marked when its numerator
 * counts it, or only those), or a distinct count's values.
 */
export async function drillItems(
	o: Opened,
	ask: { set: WireQuery; line: LineSemantics; column: ResultColumn | undefined; only: boolean },
	page: { after?: string; limit?: number },
): Promise<DrillItemsView> {
	const { model } = o.x.rt.options;
	const { set, line } = ask;
	const rows = population(model, set, o.drill, ask.only && line.numerator !== undefined);
	if (line.semantics === "distinct" && line.value !== undefined)
		return distinctItems(o, rows, line.value);
	const { title, badge, ...readShape } = itemsShape(model, set, o.drill, line);
	const after = page.after === undefined ? {} : { after: page.after };
	const page1 = { limit: page.limit ?? ITEMS_LIMIT, shape: readShape, ...after };
	const [read, numerator] = await Promise.all([
		itemsOf(running(o.x, rows), page1, { line, column: ask.column }),
		numeratorOf(o, set, line, ask.only),
	]);
	return {
		by: "items",
		...read,
		...(title === undefined ? {} : { title }),
		...(badge === undefined ? {} : { badge }),
		...(line.value === undefined ? {} : { value: line.value }),
		...numerator,
		sort: line.ranked === true ? "value" : "records",
	};
}
