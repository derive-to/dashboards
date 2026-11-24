import {
	type Cell,
	type DrillItem,
	type DrillItemsView,
	type ItemColumn,
	type Model,
	type RecordColumn,
	type ResultColumn,
	resolveDimension,
	type WireQuery,
} from "@derive-to/dashboards-core";
import {
	countQuery,
	flagCell,
	itemsShape,
	type LineSemantics,
	population,
	storedCell,
} from "@derive-to/dashboards-core/internal";
import { drillRead, readableColumns, running } from "./drill-access";
import { distinctItems, ITEMS_LIMIT } from "./drill-distinct";
import { fingerprint } from "./drill-identity";
import { itemId, keyHidden, linked } from "./drill-item-id";
import type { Opened } from "./drill-open";
import { lineValue } from "./drill-summary";
import { type Execution, execute } from "./execute";
import { namesOf } from "./labels";
import { type Page, readPage } from "./records-read";

/** How the line's own fields read: the value as the measure reads, the numerator flag by its name. */
type Reading = { line: LineSemantics; column: ResultColumn | undefined };

/** A column as Items show it: the line's value labelled, typed and formatted as the line, the flag as its numerator, a number with its model format. */
function columnOf(model: Model, source: string, c: RecordColumn, r: Reading): ItemColumn {
	if (c.member === r.line.value && r.line.stored !== undefined && r.column !== undefined) {
		const unit = r.column.unit;
		return {
			member: c.member,
			label: r.column.label,
			type: r.column.type,
			...(unit === undefined ? {} : { unit }),
		};
	}
	if (c.member === r.line.numerator?.flag)
		return { member: c.member, label: r.line.numerator.label, type: "boolean" };
	const format = resolveDimension(model, source, c.member)?.dimension.format;
	return format === undefined ? c : { ...c, format };
}

/** A page of records as items: each with its source, id, key (unless hidden), values and link. */
async function itemsOf(o: Opened, x: Execution, page: Page, r: Reading) {
	const by = await fingerprint(o.x.rt, o.scope.principal);
	const read = await readPage(x, { ...page, by });
	const { source } = x.query;
	const { model } = x.rt.options;
	const hide = keyHidden(model, source);
	const names = model.sources[source]?.key ?? [];
	const keys = read.keys ?? [];
	const stored = r.line.stored;
	const cell = (member: string, v: Cell) => {
		if (member === r.line.numerator?.flag) return flagCell(v);
		return member === r.line.value && stored !== undefined ? storedCell(stored.numeric, v) : v;
	};
	const items = await Promise.all(
		read.rows.map(async (row, n) => {
			const key = keys[n] ?? [];
			const item: DrillItem = {
				source,
				id: await itemId(o, source, key, hide),
				...(hide ? {} : { key: Object.fromEntries(names.map((k, i) => [k, key[i] ?? null])) }),
				values: Object.fromEntries(
					read.columns.map((c, i) => [c.member, cell(c.member, row[i] ?? null)]),
				),
			};
			return linked(o, item);
		}),
	);
	// A field shown as another (a plan id as its name) is named for this page's values, read as
	// the tile's names are: under the same viewer and lock.
	const columns = await Promise.all(
		read.columns.map(async (c, i) => {
			const column = columnOf(model, source, c, r);
			const values = read.rows.map((row) => row[i]);
			const labels = await namesOf(model, { source, member: c.member, keys: values }, (query) =>
				execute({ ...o.x, query }),
			);
			return labels === undefined ? column : { ...column, labels };
		}),
	);
	return { source, columns, items, ...(read.next === undefined ? {} : { next: read.next }) };
}

/** A ratio's numerator: its label and flag, how many rows it counts, and whether the list shows only those. */
async function numeratorOf(o: Opened, set: WireQuery, line: LineSemantics, only: boolean) {
	const numerator = line.numerator;
	if (numerator === undefined) return {};
	const { model } = o.x.rt.options;
	const counted = await drillRead(o, countQuery(population(model, set, o.drill, true)));
	return {
		numerator: {
			...numerator,
			count: lineValue(counted, "m1"),
			...(only ? { only: true as const } : {}),
			...(numerator.flag === undefined ? { unmarked: true as const } : {}),
		},
	};
}

/**
 * A page of a drill's Items, as its line's kind reads them (Rules, section 2): the rows of its
 * population (a count's own rows, a sum's with the summed field, an average's or percentile's
 * rows with a value sorted by it, a ratio's denominator rows, each marked when its numerator
 * counts it, or only those), or a distinct count's values. Only columns the viewer may read
 * are listed.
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
		return distinctItems(o, rows, line.value, page);
	const { title, badge, sorted, fixed, ...shape } = itemsShape(model, set, o.drill, line);
	const columns = await readableColumns(o, set.source, shape.columns);
	const after = page.after === undefined ? {} : { after: page.after };
	const read = { limit: page.limit ?? ITEMS_LIMIT, shape: { ...shape, columns }, ...after };
	const [listed, numerator] = await Promise.all([
		itemsOf(o, running(o.x, rows), read, { line, column: ask.column }),
		page.after === undefined ? numeratorOf(o, set, line, ask.only) : Promise.resolve({}),
	]);
	return { ...itemsView(listed, { title, badge, sorted, fixed }, line), ...numerator };
}

type Shape = ReturnType<typeof itemsShape>;

/** The Items view from a page: the title and badge only where their column is listed. */
function itemsView(
	listed: Awaited<ReturnType<typeof itemsOf>>,
	hints: { [K in "title" | "badge" | "sorted"]: Shape[K] | undefined } & Pick<Shape, "fixed">,
	line: LineSemantics,
): DrillItemsView {
	const { title, badge, sorted, fixed } = hints;
	const shown = (member: string | undefined) =>
		member !== undefined && listed.columns.some((c) => c.member === member);
	return {
		by: "items",
		...listed,
		...(title !== undefined && shown(title) ? { title } : {}),
		...(badge !== undefined && shown(badge.member) ? { badge } : {}),
		...(line.value === undefined ? {} : { value: line.value }),
		...(sorted === undefined ? {} : { sorted }),
		...(fixed.length === 0 ? {} : { fixed }),
		...(line.percentile === undefined ? {} : { percentile: line.percentile }),
		sort: line.ranked === true ? "value" : "records",
	};
}
