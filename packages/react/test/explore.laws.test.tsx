import {
	type DateRange,
	type Doc,
	encodeExplore,
	exploreFrom,
	metaReads,
	type Picks,
	type StoredFilter,
	type StoredQuery,
	savedQuery,
	type Widget,
} from "@derive-to/dashboards-core";
import { decodeExplore } from "@derive-to/dashboards-core/schema";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type BuilderState, emptyBuilder, setTitle, widgetOf } from "../src/builder/base";
import { setDescription } from "../src/builder/entries";
import * as ops from "../src/builder/state";
import { META } from "./fixtures";

// Laws of Explore's two ways of keeping a chart.
//
// A link carries the chart whole: every widget the builder makes, by any run of its changes,
// comes back from its link as it was (`decodeExplore(encodeExplore(w))`).
//
// Save to tile writes only what the person changed: a tile explored under the dashboard's own
// filter, its lock and the viewer's picks, then given another kind and saved back, holds the
// query that kind alone would have given the tile over the dates it was explored at (a kind over
// time picks its grain for the dates on screen), with the tile's own range. The parts that came from the dashboard are
// known by their ids, not their text, and are not written into it, where the tile would take
// them twice; a kind that changes nothing in the query leaves the stored query as it was.

const KINDS = ["number", "line", "bar", "table", "list", "area", "heatmap", "funnel", "parts"];

/** One change the builder's page can make, as the person makes it. */
const change: fc.Arbitrary<(s: BuilderState) => BuilderState> = fc.oneof(
	fc
		.constantFrom("task.count", "task.hours", "person.count", "invoice.revenue")
		.map((m) => (s: BuilderState) => ops.addMeasure(META, s, m)),
	fc
		.constantFrom("task.status", "task.assignee.name")
		.map((f) => (s: BuilderState) => ops.addGroup(META, s, f)),
	fc
		.constantFrom("day" as const, "week" as const, "month" as const, "total" as const)
		.map((grain) => (s: BuilderState) => ops.setTime(META, s, { grain })),
	fc
		.record({
			op: fc.constantFrom("equals" as const, "notIn" as const, "set" as const),
			value: fc.string({ maxLength: 6 }),
		})
		.map(
			({ op, value }) =>
				(s: BuilderState) =>
					ops.addFilter(META, s, {
						member: "task.status",
						op,
						values: op === "set" ? [] : [value],
					}),
		),
	fc.constantFrom(...KINDS).map((kind) => (s: BuilderState) => ops.pickKind(META, s, kind)),
	fc.string({ maxLength: 30 }).map((title) => (s: BuilderState) => setTitle(META, s, title)),
	fc.string({ maxLength: 40 }).map((text) => (s: BuilderState) => setDescription(META, s, text)),
);

/** A chart through its link and back; none for none. */
const throughLink = (widget: Widget | undefined) =>
	widget === undefined ? undefined : decodeExplore(encodeExplore(widget));

describe("law: a link carries the chart whole", () => {
	it("gives back every widget the builder makes as it was", () => {
		let made = 0;
		fc.assert(
			fc.property(fc.array(change, { minLength: 1, maxLength: 8 }), (changes) => {
				const widget = widgetOf(changes.reduce((s, c) => c(s), emptyBuilder()));
				made += Number(widget !== undefined);
				expect(throughLink(widget)).toEqual(widget);
			}),
			{ numRuns: 400 },
		);
		expect(made).toBeGreaterThan(100);
	});
});

const own = fc.constantFrom<StoredFilter | undefined>(
	undefined,
	{ id: "f1", member: "task.status", op: "equals", values: ["done"] },
	{ id: "filters", all: [{ id: "f1", member: "task.status", op: "notEquals", values: ["open"] }] },
	{
		id: "filters",
		any: [
			{ id: "f1", member: "task.status", op: "equals", values: ["done"] },
			{ id: "f2", member: "task.assignee.name", op: "equals", values: ["Ada"] },
		],
	},
);

const tileQuery = fc
	.record({
		filters: own,
		grouped: fc.boolean(),
		grain: fc.constantFrom(undefined, "week" as const),
	})
	.map(
		({ filters, grouped, grain }): StoredQuery => ({
			kind: "aggregate",
			source: "task",
			measures: [{ id: "count", measure: "task.count" }],
			...(grouped ? { dimensions: [{ id: "status", member: "task.status" }] } : {}),
			time: {
				dimension: "task.createdAt",
				range: { last: 30, unit: "day", includeCurrent: true },
				...(grain === undefined ? {} : { grain }),
			},
			...(filters === undefined ? {} : { filters }),
		}),
	);

function docOf(tile: Widget, scoped: boolean, locked: boolean): Doc {
	return {
		specVersion: 1,
		meta: { title: "Tasks" },
		tabs: [{ id: "main", title: "Main", layout: [{ widget: "t", x: 0, y: 0, w: 6, h: 4 }] }],
		widgets: { t: tile },
		controls: [
			{
				id: "status",
				label: "Status",
				kind: "filter",
				member: "task.status",
				ops: ["in"],
				values: "lookup",
				multi: true,
			},
			{
				id: "name",
				label: "Name",
				kind: "filter",
				member: "person.name",
				also: ["task.assignee.name"],
				ops: ["in"],
				values: "lookup",
				multi: true,
			},
			{ id: "dates", label: "Dates", kind: "date_range", presets: [] },
		],
		scope: {
			bySource: scoped
				? { task: { id: "s", member: "task.status", op: "notEquals", values: ["spam"] } }
				: {},
			dateRange: { last: 7, unit: "day", includeCurrent: true },
			...(locked
				? {
						lock: [
							{
								id: "l",
								on: "task",
								filter: { id: "x", member: "task.status", op: "notEquals", values: ["secret"] },
							},
						],
					}
				: {}),
		},
	};
}

const picks = fc.record(
	{
		status: fc.constant({ op: "in" as const, values: ["done"] }),
		name: fc.constant({ op: "in" as const, values: ["Ada"] }),
		dates: fc.constant({ last: 90, unit: "day" as const, includeCurrent: true }),
	},
	{ requiredKeys: [] },
);

/** A query over another range. */
function withRange(query: StoredQuery, range: DateRange | undefined): StoredQuery {
	return query.time === undefined || range === undefined
		? query
		: { ...query, time: { ...query.time, range } };
}

/** A query the builder may not have made, over another range; none for none. */
const maybeWithRange = (query: StoredQuery | undefined, range: DateRange | undefined) =>
	query === undefined ? undefined : withRange(query, range);

/** The dates a tile was explored at: those of the free query it became, else its own. */
function exploredRange(doc: Doc, picked: Picks, query: StoredQuery) {
	const shown = exploreFrom(doc, "t", { picks: picked }, metaReads(META));
	return shown.widget.queries["main"]?.time?.range ?? query.time?.range;
}

/** The tile explored under the dashboard and the picks, then changed by `edit`, and saved back. */
function exploredAndSaved(doc: Doc, picked: Picks, edit: (s: BuilderState) => BuilderState) {
	const { widget } = exploreFrom(doc, "t", { picks: picked }, metaReads(META));
	const arrived = widget.queries["main"]?.time?.range;
	const built = widgetOf(edit(emptyBuilder(widget)));
	const main = built?.queries["main"];
	const stored = doc.widgets["t"]?.queries["main"];
	if (main === undefined || stored === undefined) throw new Error("No main query.");
	return savedQuery(main, stored, arrived);
}

describe("law: Save to tile writes only what the person changed", () => {
	it("explored, given another kind and saved, holds what that kind alone gives the tile", () => {
		fc.assert(
			fc.property(
				tileQuery,
				fc.constantFrom(...KINDS),
				fc.boolean(),
				fc.boolean(),
				picks,
				(query, kind, scoped, locked, picked) => {
					const tile: Widget = { kind: "bar", title: "Tasks", queries: { main: query } };
					const doc = docOf(tile, scoped, locked);
					const saved = exploredAndSaved(doc, picked as Picks, (s) => ops.pickKind(META, s, kind));
					// A kind over time picks its grain for the dates on screen: the tile alone is read
					// over the dates it was explored at, and keeps its own range.
					const range = exploredRange(doc, picked as Picks, query);
					const seen = { ...tile, queries: { main: withRange(query, range) } };
					const alone = widgetOf(ops.pickKind(META, emptyBuilder(seen), kind))?.queries["main"];
					expect(saved).toEqual(maybeWithRange(alone, query.time?.range));
				},
			),
			{ numRuns: 400 },
		);
	});

	it("explored, given a kind that leaves the query be, and saved, leaves the stored query as it was", () => {
		fc.assert(
			fc.property(tileQuery, fc.boolean(), fc.boolean(), picks, (query, scoped, locked, picked) => {
				const tile: Widget = { kind: "bar", title: "Tasks", queries: { main: query } };
				const doc = docOf(tile, scoped, locked);
				// A table reads what a bar reads: the kind changes, the query does not.
				const saved = exploredAndSaved(doc, picked as Picks, (s) => ops.pickKind(META, s, "table"));
				expect(saved).toEqual(query);
			}),
			{ numRuns: 300 },
		);
	});
});
