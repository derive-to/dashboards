import type { StoredQuery, Widget } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import * as base from "../src/builder/base";
import * as calc from "../src/builder/calc";
import { type Display, offers, pruned, setOption, toggleEntry } from "../src/builder/display";
import * as ops from "../src/builder/state";
import { META } from "./fixtures";

/** Two measures, one group and one calc: every kind of entry an option may name. */
const QUERY: StoredQuery = {
	kind: "aggregate",
	source: "task",
	measures: [
		{ id: "count", measure: "task.count" },
		{ id: "hours", measure: "task.hours" },
	],
	dimensions: [{ id: "status", member: "task.status" }],
	calc: [{ id: "share", formula: { op: "/", args: [{ ref: "count" }, { ref: "hours" }] } }],
};

const VALUES = ["count", "hours", "share"];
const ANY = ["count", "hours", "status", "share"];

describe("what the builder offers for each kind", () => {
	it.each([
		[
			"number",
			[
				["value", "entry", VALUES],
				["secondary", "entry", VALUES],
				["full", "boolean", []],
			],
		],
		[
			"table",
			[
				["bars", "entries", VALUES],
				["heat", "entries", VALUES],
				["compact", "boolean", []],
				["full", "boolean", []],
			],
		],
		[
			"list",
			[
				["title", "entry", ANY],
				["subtitle", "entries", ANY],
				["avatar", "entry", ANY],
				["meta", "entry", ANY],
				["href", "text", []],
			],
		],
		["line", []],
		["bar", [["against", "entry", VALUES]]],
		["area", [["share", "boolean", []]]],
		["multiples", [["ownScales", "boolean", []]]],
		["heatmap", []],
		["funnel", []],
		["pie", []],
	])("a %s takes its own options, then the two every kind has", (kind, own) => {
		const shared = [
			["keepDateRange", "boolean", []],
			["empty", "text", []],
		];
		const offered = offers(kind, QUERY).map((o) => [o.name, o.shape, o.entries]);
		expect(offered).toEqual([...own, ...shared]);
	});

	it("leaves out an option with no entry it may name", () => {
		const noValues: StoredQuery = { ...QUERY, measures: [], calc: [] };
		expect(offers("table", noValues).map((o) => o.name)).toEqual([
			"compact",
			"full",
			"keepDateRange",
			"empty",
		]);
	});

	it("offers a figure to pick, or a value to read against, only with a second value", () => {
		const oneValue: StoredQuery = {
			...QUERY,
			measures: [{ id: "count", measure: "task.count" }],
			calc: [],
		};
		expect(offers("number", oneValue).map((o) => o.name)).toEqual([
			"full",
			"keepDateRange",
			"empty",
		]);
		expect(offers("bar", oneValue).map((o) => o.name)).toEqual(["keepDateRange", "empty"]);
		expect(offers("table", oneValue).map((o) => o.name)).toContain("bars");
	});
});

describe("setting and clearing an option", () => {
	it.each<[string, Display, string, unknown, Display]>([
		["sets an entry", {}, "secondary", "hours", { secondary: "hours" }],
		["changes an entry", { secondary: "hours" }, "secondary", "share", { secondary: "share" }],
		["clears an entry", { secondary: "hours" }, "secondary", undefined, {}],
		["turns a boolean on", {}, "full", true, { full: true }],
		["turns it off by removing it", { full: true }, "full", false, {}],
		["trims a text", {}, "empty", "  No tasks yet ", { empty: "No tasks yet" }],
		["removes an empty text", { empty: "No tasks" }, "empty", "   ", {}],
		["removes an empty list", { bars: ["count"] }, "bars", [], {}],
		[
			"leaves others alone",
			{ colors: { a: "red" }, own: 1 },
			"full",
			true,
			{ colors: { a: "red" }, own: 1, full: true },
		],
	])("%s", (_, display, name, value, expected) => {
		expect(setOption(display, name, value)).toEqual(expected);
	});

	it.each<[string, Display, string, boolean, Display]>([
		["ticks one", {}, "share", true, { bars: ["share"] }],
		["keeps the query's order", { bars: ["share"] }, "count", true, { bars: ["count", "share"] }],
		["unticks one", { bars: ["count", "share"] }, "count", false, { bars: ["share"] }],
		["removes the last", { bars: ["share"] }, "share", false, {}],
		["reads an answer's alias", { bars: ["m2"] }, "count", true, { bars: ["count", "hours"] }],
	])("several entries: %s", (_, display, entry, on, expected) => {
		expect(toggleEntry(display, QUERY, { name: "bars", entry, on })).toEqual(expected);
	});
});

const KEPT = { colors: { Tasks: "#7c3aed" }, comparisons: { done: ["task.status"] }, mine: [1] };
const without = (query: StoredQuery, change: Partial<StoredQuery>): StoredQuery => ({
	...query,
	...change,
});

describe("keeping a display valid as the query and the kind change", () => {
	it.each<[string, Display, StoredQuery, string, Display]>([
		[
			"removing the entry a number shows drops value",
			{ value: "hours", secondary: "count" },
			without(QUERY, { measures: [{ id: "count", measure: "task.count" }] }),
			"number",
			{ secondary: "count" },
		],
		[
			"removing one of the bars drops just that one",
			{ bars: ["count", "hours"], heat: ["hours"] },
			without(QUERY, { measures: [{ id: "count", measure: "task.count" }] }),
			"table",
			{ bars: ["count"] },
		],
		[
			"swapping a group for another drops the list parts that named the old one",
			{ title: "status", subtitle: ["status", "count"], meta: "hours" },
			without(QUERY, { dimensions: [{ id: "owner", member: "task.owner" }] }),
			"list",
			{ subtitle: ["count"], meta: "hours" },
		],
		[
			"removing a calc drops what named it",
			{ value: "share", secondary: "count" },
			without(QUERY, { calc: [] }),
			"number",
			{ secondary: "count" },
		],
		[
			"an alias that now means another entry becomes the entry's own id",
			{ bars: ["m2"] },
			without(QUERY, { measures: [{ id: "hours", measure: "task.hours" }] }),
			"table",
			{ bars: ["hours"] },
		],
		[
			"a kind change drops what the new kind does not take",
			{ bars: ["count"], full: true, compact: true, keepDateRange: true, empty: "None" },
			QUERY,
			"number",
			{ full: true, keepDateRange: true, empty: "None" },
		],
		[
			"a host's own kind keeps only the two every kind has",
			{ value: "count", keepDateRange: true },
			QUERY,
			"pie",
			{ keepDateRange: true },
		],
	])(
		"%s, keeping colours, comparisons and a host's own option",
		(_, display, after, kind, expected) => {
			const fit = { kind, before: QUERY, after };
			expect(pruned({ ...display, ...KEPT }, fit)).toEqual({ ...expected, ...KEPT });
		},
	);

	it("drops comparisons once the query groups by nothing: the server refuses a table of them with no group", () => {
		const after = without(QUERY, { dimensions: [] });
		const { comparisons: _gone, ...rest } = KEPT;
		expect(pruned({ compact: true, ...KEPT }, { kind: "table", before: QUERY, after })).toEqual({
			compact: true,
			...rest,
		});
	});
});

/** A table widget made in code: options the builder edits, and ones it keeps as they are. */
const MADE_IN_CODE = {
	kind: "table",
	title: "Tasks",
	queries: { main: QUERY },
	display: { bars: ["count"], heat: ["share"], full: true, ...KEPT },
} as unknown as Widget;

describe("the display in the builder's state", () => {
	it("saves an opened widget's display back identical when nothing is touched", () => {
		expect(base.widgetOf(base.emptyBuilder(MADE_IN_CODE))).toEqual(MADE_IN_CODE);
	});

	it("writes an option set in the builder, and no display once every option is cleared", () => {
		let state = ops.addMeasure(META, base.emptyBuilder(), "task.count");
		state = ops.setDisplay(META, state, "full", true);
		expect(base.widgetOf(state)?.display).toEqual({ full: true });
		state = ops.setDisplay(META, state, "full", false);
		expect(base.widgetOf(state)).not.toHaveProperty("display");
	});

	it("ticks one of several entries", () => {
		let state = ops.addMeasure(META, base.emptyBuilder(), "task.count");
		state = ops.toggleDisplay(META, state, { name: "bars", entry: "count", on: true });
		expect(base.widgetOf(state)?.display).toEqual({ bars: ["count"] });
	});

	it("prunes on removing a measure, a group and a calc, and on changing kind", () => {
		// With its only group gone the table groups by nothing, and its comparisons go with it.
		const { comparisons: _gone, ...others } = KEPT;
		let state = base.emptyBuilder(MADE_IN_CODE);
		state = ops.removeGroup(META, state, "status");
		expect(state.display).toEqual({ bars: ["count"], heat: ["share"], full: true, ...others });
		state = calc.removeCalc(META, state, "share");
		expect(state.display).toEqual({ bars: ["count"], full: true, ...others });
		state = base.setKind(state, "number");
		expect(state.display).toEqual({ full: true, ...others });
		state = ops.setDisplay(META, state, "value", "hours");
		state = ops.removeMeasure(META, state, "hours");
		expect(base.widgetOf(state)?.display).toEqual({ full: true, ...others });
	});

	it("says a display is kept aside only for what the builder does not edit", () => {
		const edited = { ...MADE_IN_CODE, display: { bars: ["count"], full: true } } as Widget;
		expect(base.keptAside(base.emptyBuilder(edited)).display).toBe(false);
		expect(base.keptAside(base.emptyBuilder(MADE_IN_CODE)).display).toBe(true);
		const oneValue = {
			kind: "number",
			title: "Tasks",
			queries: { main: { ...QUERY, measures: [QUERY.measures[0]], calc: [] } },
			display: { value: "count" },
		} as unknown as Widget;
		expect(base.keptAside(base.emptyBuilder(oneValue)).display).toBe(true);
	});
});
