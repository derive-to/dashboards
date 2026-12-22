import {
	type Cell,
	type DrillItem,
	type DrillItemsView,
	type DrillView,
	type ItemColumn,
	type Model,
	type RecordColumn,
	type ResultColumn,
	resolveDimension,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";
import {
	countQuery,
	drillMeasure,
	flagCell,
	itemsShape,
	type LineSemantics,
	population,
	storedCell,
} from "@derive-to/dashboards-core/internal";
import { drillAdmits, drillRead, namesRead, readableColumns, running } from "./drill-access";
import { distinctItems, ITEMS_LIMIT } from "./drill-distinct";
import { fingerprint } from "./drill-identity";
import { itemId, keyHidden, linked } from "./drill-item-id";
import type { Opened } from "./drill-open";
import { lineValue } from "./drill-summary";
import type { Execution } from "./execute";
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
	const keyed = model.sources[source]?.key ?? [];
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
				...(hide ? {} : { key: Object.fromEntries(keyed.map((k, i) => [k, key[i] ?? null])) }),
				values: Object.fromEntries(
					read.columns.map((c, i) => [c.member, cell(c.member, row[i] ?? null)]),
				),
			};
			return linked(o, item);
		}),
	);
	// A field shown as another (a plan id as its name) is named for this page's values, read as
	// the tile's names are: under the same viewer and lock.
	const names = namesRead(o);
	const columns = await Promise.all(
		read.columns.map(async (c, i) => {
			const column = columnOf(model, source, c, r);
			const values = read.rows.map((row) => row[i]);
			const labels = await namesOf(model, { source, member: c.member, keys: values }, names);
			return labels === undefined ? column : { ...column, labels };
		}),
	);
	return {
		source,
		columns,
		items,
		...(read.next === undefined ? {} : { next: read.next }),
		...(read.truncated === true ? { truncated: true as const } : {}),
		...canOf(read),
	};
}

/** What the list can be asked, of the fields listed for this viewer only. */
function canOf({ can, columns }: Pick<Awaited<ReturnType<typeof readPage>>, "can" | "columns">) {
	if (can === undefined) return {};
	const sort = can.sort?.filter((s) => columns.some((c) => c.member === s.member)) ?? [];
	return {
		can: {
			...(can.search === true ? { search: true as const } : {}),
			...(sort.length === 0 ? {} : { sort }),
		},
	};
}

type ItemsAsk = Extract<DrillView, { by: "items" }>;

/** The Items asked for: the drill's query, its line and that line's column, and the view. */
type Ask = {
	set: WireQuery;
	line: LineSemantics;
	column: ResultColumn | undefined;
	view: ItemsAsk;
};

const cannot = (what: string): never => {
	throw new EngineError("DRILL_UNSUPPORTED", `This list cannot ${what}.`);
};

/**
 * Refuses a search or a sort the list did not say it can do, so one that whoever serves the
 * rows ignored is never shown as applied. The model's own order is no one's choice: never refused.
 */
function checkCan({ search, order }: ItemsAsk, can?: DrillItemsView["can"]): void {
	if (search !== undefined && can?.search !== true) cannot("be searched");
	const by = can?.sort?.find((s) => s.member === order?.member);
	if (order !== undefined && by?.dirs.includes(order.dir) !== true) cannot("be sorted that way");
}

/** The order a reader chose, as the page is laid out: by a column listed for them, or refused. */
function chosenShape(model: Model, source: string, ask: { view: ItemsAsk; columns: string[] }) {
	const { order } = ask.view;
	if (order === undefined) return {};
	const name = ask.columns.find((n) => `${source}.${n}` === order.member);
	if (name === undefined) return cannot("be sorted that way");
	const time = model.sources[source]?.dimensions[name]?.kind === "time";
	return { order: [[name, order.dir] as const], sorted: { ...order, time } };
}

/**
 * What a page of rows shows, is ordered by and is searched for, with the line it is listed for,
 * and what the view says of it: the reader's own order where they chose one.
 */
async function pageShape(o: Opened, { set, line, view }: Omit<Ask, "column">) {
	const { model } = o.x.rt.options;
	const { title, badge, sorted, fixed, ...own } = itemsShape(model, set, o.drill, line);
	const columns = await readableColumns(o, set.source, own.columns);
	const { sorted: chosen, ...order } = chosenShape(model, set.source, { view, columns });
	const measure = drillMeasure(set, o.drill);
	return {
		shape: {
			...own,
			...order,
			columns,
			...(view.search === undefined ? {} : { search: view.search }),
			...(measure === undefined ? {} : { measure }),
		},
		hints: { title, badge, sorted: chosen ?? sorted, fixed },
		/** Whether the rows stand by the line's value: a reader's own order replaces that. */
		byValue: line.ranked === true && chosen === undefined,
	};
}

/** How many rows a ratio's numerator counts behind the drill, as a query: its own condition is in it. */
const numeratorCount = (o: Opened, set: WireQuery) =>
	countQuery(population(o.x.rt.options.model, set, o.drill, true));

/**
 * A ratio's numerator, for the first page of its Items: its label and flag, how many rows it
 * counts, and whether the list shows only those.
 */
async function numeratorOf(o: Opened, ask: { set: WireQuery; line: LineSemantics; only: boolean }) {
	const numerator = ask.line.numerator;
	if (numerator === undefined) return {};
	const counted = await drillRead(o, numeratorCount(o, ask.set));
	return {
		numerator: {
			...numerator,
			count: lineValue(counted, "m1"),
			...(ask.only ? { only: true as const } : {}),
			...(numerator.flag === undefined ? { unmarked: true as const } : {}),
		},
	};
}

/**
 * What a later page of a ratio's Items passes before it is read. Every page marks the rows the
 * numerator counts, and only the first reads the numerator's count; so a later page passes the
 * checks that read does (`drillAdmits`), without reading it. A reader refused what the
 * numerator's own condition reads after their first page is refused the next.
 */
async function admitNumerator(o: Opened, ask: { set: WireQuery; line: LineSemantics }) {
	if (ask.line.numerator !== undefined) await drillAdmits(o, numeratorCount(o, ask.set));
}

/**
 * A page of a drill's Items, as its line's kind reads them (Rules, section 2): the rows of its
 * population (a count's own rows, a sum's with the summed field, an average's or percentile's
 * rows with a value sorted by it, a ratio's denominator rows, each marked when its numerator
 * counts it, or only those), or a distinct count's values. Only columns the viewer may read
 * are listed. A search or an order of the reader's is of the whole list (`checkCan`).
 */
export async function drillItems(
	o: Opened,
	ask: Ask,
	page: { after?: string; limit?: number },
): Promise<DrillItemsView> {
	const { model } = o.x.rt.options;
	const { set, line, view } = ask;
	const only = view.numerator === true;
	const rows = population(model, set, o.drill, only && line.numerator !== undefined);
	if (line.semantics === "distinct" && line.value !== undefined) {
		checkCan(view);
		return distinctItems(o, rows, line.value, page);
	}
	const { shape, hints, byValue } = await pageShape(o, ask);
	const after = page.after === undefined ? {} : { after: page.after };
	const read = { limit: page.limit ?? ITEMS_LIMIT, shape, ...after };
	const first = page.after === undefined;
	if (!first) await admitNumerator(o, ask);
	const [listed, numerator] = await Promise.all([
		itemsOf(o, running(o.x, rows), read, { line, column: ask.column }),
		first ? numeratorOf(o, { set, line, only }) : Promise.resolve({}),
	]);
	checkCan(view, listed.can);
	const sort = byValue ? ("value" as const) : ("records" as const);
	return { ...itemsView(listed, hints, line), sort, ...numerator };
}

type Shape = ReturnType<typeof itemsShape>;

/** The Items view from a page: the title and badge only where their column is listed. */
function itemsView(
	listed: Awaited<ReturnType<typeof itemsOf>>,
	hints: { [K in "title" | "badge" | "sorted"]: Shape[K] | undefined } & Pick<Shape, "fixed">,
	line: LineSemantics,
): Omit<DrillItemsView, "sort"> {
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
	};
}
