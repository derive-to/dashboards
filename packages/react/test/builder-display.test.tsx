import type { StoredQuery, Widget } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import * as base from "../src/builder/base";
import * as calc from "../src/builder/calc";
import {
	type Display,
	drawn,
	offers,
	pruned,
	setOption,
	toggleEntry,
} from "../src/builder/display";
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
				["target", "entry", VALUES],
				["full", "boolean", []],
			],
		],
		[
			"table",
			[
				["bars", "entries", VALUES],
				["heat", "entries", VALUES],
				["dots", "entries", VALUES],
				["parts", "entries", VALUES],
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
				["records", "boolean", []],
			],
		],
		["line", [["around", "entry", VALUES]]],
		[
			"bar",
			[
				["against", "entry", VALUES],
				["goal", "boolean", []],
				["around", "entry", VALUES],
				["namesInside", "boolean", []],
			],
		],
		["area", [["share", "boolean", []]]],
		["multiples", [["ownScales", "boolean", []]]],
		["heatmap", []],
		["funnel", []],
		["parts", [["namesUnder", "boolean", []]]],
		["density", []],
		[
			"scatter",
			[
				["fit", "fit", []],
				["panels", "boolean", []],
				["across", "entry", VALUES],
				["up", "entry", VALUES],
			],
		],
		["slope", []],
		[
			"interval",
			[
				["low", "entry", VALUES],
				["high", "entry", VALUES],
				["intervalLabel", "text", []],
			],
		],
		["calendar", []],
		["chord", []],
		[
			"loom",
			[
				["fromLabel", "text", []],
				["toLabel", "text", []],
			],
		],
		["pie", []],
	])("a %s takes its own options, then the three every kind has", (kind, own) => {
		const shared = [
			["keepDateRange", "boolean", []],
			["keepFilters", "boolean", []],
			["empty", "text", []],
		];
		const offered = offers(kind, QUERY).map((o) => [o.name, o.shape, o.entries]);
		expect(offered).toEqual([...own, ...shared]);
	});

	it("offers a table's small charts only over time buckets, and its change only against a period", () => {
		const names = (time: NonNullable<StoredQuery["time"]>) =>
			offers("table", { ...QUERY, time }).map((o) => o.name);
		const range = { last: 30, unit: "day" as const, includeCurrent: true };
		const dated = { dimension: "task.createdAt", range };
		expect(offers("table", QUERY).map((o) => o.name)).not.toContain("trend");
		expect(names(dated)).not.toContain("trend");
		expect(names({ ...dated, grain: "week" })).toContain("trend");
		expect(names(dated)).not.toContain("change");
		expect(names({ ...dated, compare: "previous_period" })).toContain("change");
	});

	it("offers columns shaded by value, small charts of columns and a fill between lines only over time buckets", () => {
		const range = { last: 30, unit: "day" as const, includeCurrent: true };
		const weekly = {
			...QUERY,
			time: { dimension: "task.createdAt", range, grain: "week" as const },
		};
		const names = (kind: string, query: StoredQuery) => offers(kind, query).map((o) => o.name);
		expect(names("bar", QUERY)).not.toContain("shade");
		expect(names("bar", weekly)).toContain("shade");
		expect(names("multiples", QUERY)).not.toContain("columns");
		expect(names("multiples", weekly)).toContain("columns");
		expect(names("line", QUERY)).not.toContain("between");
		expect(offers("line", weekly).find((o) => o.name === "between")).toEqual({
			name: "between",
			shape: "entries",
			entries: VALUES,
		});
	});

	it("offers a fill between lines for one value only against a period, and a level or a goal only with a second value", () => {
		const range = { last: 30, unit: "day" as const, includeCurrent: true };
		const time = { dimension: "task.createdAt", range, grain: "week" as const };
		const one: StoredQuery = {
			...QUERY,
			measures: [{ id: "count", measure: "task.count" }],
			calc: [],
		};
		const names = (kind: string, query: StoredQuery) => offers(kind, query).map((o) => o.name);
		expect(names("line", { ...one, time })).not.toContain("between");
		expect(names("line", { ...one, time: { ...time, compare: "previous_period" } })).toContain(
			"between",
		);
		expect(names("bar", one)).not.toContain("around");
		expect(names("bar", one)).not.toContain("goal");
		expect(names("line", one)).not.toContain("around");
	});

	it("asks for the whole when a table over time ticks its first small chart, and drops it with the last", () => {
		const time = {
			dimension: "task.createdAt",
			range: { last: 30, unit: "day" as const, includeCurrent: true },
			grain: "week" as const,
		};
		const state: base.BuilderState = {
			title: "Tasks",
			titleSet: true,
			kind: "table",
			kindSet: true,
			query: { ...QUERY, time },
		};
		const ticked = ops.toggleDisplay(META, state, { name: "trend", entry: "count", on: true });
		expect([ticked.display?.["trend"], ticked.query?.time?.whole]).toEqual([["count"], true]);
		const unticked = ops.toggleDisplay(META, ticked, { name: "trend", entry: "count", on: false });
		expect(unticked.query?.time?.whole).toBeUndefined();
	});

	it("offers a scatter's pictures only with a second field, as a choice of the query's fields", () => {
		const twoFields: StoredQuery = {
			...QUERY,
			dimensions: [
				{ id: "status", member: "task.status" },
				{ id: "owner", member: "task.assignee.name" },
			],
		};
		expect(offers("scatter", QUERY).map((o) => o.name)).not.toContain("image");
		expect(offers("scatter", twoFields).find((o) => o.name === "image")).toEqual({
			name: "image",
			shape: "entry",
			entries: ["status", "owner"],
		});
	});

	it("offers a level or an end only with the values it is read beside", () => {
		const withValues = (count: number): StoredQuery => ({
			...QUERY,
			measures: [
				{ id: "count", measure: "task.count" },
				{ id: "hours", measure: "task.hours" },
			].slice(0, Math.min(count, 2)),
			calc: Array.from({ length: Math.max(0, count - 2) }, (_v, i) => ({
				id: `level${String(i)}`,
				formula: { lit: i },
			})),
		});
		const names = (kind: string, count: number) =>
			offers(kind, withValues(count)).map((o) => o.name);
		// A scatter's level parts the plot beside its two values, across and up.
		expect(names("scatter", 2)).not.toContain("across");
		expect(names("scatter", 2)).not.toContain("up");
		expect(names("scatter", 3)).toEqual(expect.arrayContaining(["across", "up"]));
		// A number's target is read beside its figure; a bar's or a line's level beside its value.
		// A number's target is offered with one value too: its figure can be typed.
		expect(names("number", 1)).toContain("target");
		expect(names("number", 2)).toContain("target");
		expect(names("bar", 1)).not.toContain("around");
		expect(names("bar", 2)).toContain("around");
		expect(names("line", 1)).not.toContain("around");
		expect(names("line", 2)).toContain("around");
		// An interval's low and high are beside its estimate, and its line beside all three.
		expect(names("interval", 2)).not.toContain("low");
		expect(names("interval", 2)).not.toContain("high");
		expect(names("interval", 3)).toEqual(expect.arrayContaining(["low", "high"]));
		expect(names("interval", 3)).not.toContain("reference");
		expect(names("interval", 4)).toContain("reference");
	});

	it("leaves out an option with no entry it may name", () => {
		const noValues: StoredQuery = { ...QUERY, measures: [], calc: [] };
		expect(offers("table", noValues).map((o) => o.name)).toEqual([
			"compact",
			"full",
			"keepDateRange",
			"keepFilters",
			"empty",
		]);
	});

	it("offers a figure to pick, or a value to read against, only with a second value", () => {
		const oneValue: StoredQuery = {
			...QUERY,
			measures: [{ id: "count", measure: "task.count" }],
			calc: [],
		};
		// A number's target stays: its figure is typed where there is no second value to pick.
		expect(offers("number", oneValue).map((o) => o.name)).toEqual([
			"target",
			"full",
			"keepDateRange",
			"keepFilters",
			"empty",
		]);
		expect(offers("bar", oneValue).map((o) => o.name)).toEqual([
			"namesInside",
			"keepDateRange",
			"keepFilters",
			"empty",
		]);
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

/** A list's query: two groups, so a row has one to name it and one for the line under its name. */
const LISTED: StoredQuery = {
	...QUERY,
	dimensions: [
		{ id: "status", member: "task.status" },
		{ id: "created", member: "task.createdAt" },
	],
};

describe("a list's line under its title, which the tile fills itself while it is unset", () => {
	it.each<[string, Display, string[]]>([
		["every group the row does not show elsewhere", {}, ["created"]],
		["not the group the widget names as the title", { title: "created" }, ["status"]],
		["not the group at the row's end", { meta: "created" }, []],
		["not the group the picture is made of", { avatar: "created" }, []],
		["what the widget names, when it names any", { subtitle: ["count"] }, ["count"]],
		["nothing, when the widget says nothing", { subtitle: [] }, []],
	])("draws %s", (_, display, expected) => {
		expect(drawn(display, LISTED, "subtitle")).toEqual(expected);
	});

	it("is cleared by unticking what the tile drew, and stays cleared", () => {
		const cleared = toggleEntry({}, LISTED, { name: "subtitle", entry: "created", on: false });
		expect(cleared).toEqual({ subtitle: [] });
		expect(drawn(cleared, LISTED, "subtitle")).toEqual([]);
	});

	it("is added to from what the tile drew, in the query's order", () => {
		expect(toggleEntry({}, LISTED, { name: "subtitle", entry: "count", on: true })).toEqual({
			subtitle: ["count", "created"],
		});
	});

	it("leaves an option the tile does not fill as none while unset", () => {
		expect(drawn({}, QUERY, "bars")).toEqual([]);
		expect(
			toggleEntry({ bars: ["share"] }, QUERY, { name: "bars", entry: "share", on: false }),
		).toEqual({});
	});
});

describe("an option a change cleared", () => {
	const opened = (kind: string, display: Display) =>
		base.emptyBuilder({ kind, title: "Tasks", queries: { main: QUERY }, display });

	it("is named when its entry leaves the query, until the next change", () => {
		const gone = ops.removeMeasure(
			META,
			opened("number", { secondary: "hours", full: true }),
			"hours",
		);
		expect(gone.display).toEqual({ full: true });
		expect(gone.dropped).toEqual(["secondary"]);
		expect(ops.setDisplay(META, gone, "full", false).dropped).toBeUndefined();
	});

	it("drops a number's target when its entry leaves the query, as a second figure is", () => {
		const set = ops.setDisplay(META, opened("number", {}), "target", "share");
		expect(set.display).toEqual({ target: "share" });
		const gone = calc.removeCalc(META, set, "share");
		expect([gone.display, gone.dropped]).toEqual([{}, ["target"]]);
	});

	it("is named when the kind stops taking it", () => {
		const line = base.setKind(META, opened("table", { bars: ["count"], compact: true }), "line");
		expect(line.dropped).toEqual(["bars", "compact"]);
		expect(base.setKind(META, line, "bar").dropped).toBeUndefined();
	});

	it("is not named when the change cleared nothing", () => {
		const less = ops.removeMeasure(META, opened("table", { bars: ["count", "hours"] }), "hours");
		expect(less.display).toEqual({ bars: ["count"] });
		expect(less.dropped).toBeUndefined();
	});
});

const KEPT = { colors: { Tasks: "#7c3aed" }, comparisons: { done: ["task.priority"] }, mine: [1] };

/**
 * What of `KEPT` each kind keeps: a host's own option always, and an option of the library's
 * only where the kind takes it (comparisons on a table, colours on a chart or a number). A host's own
 * kind keeps them all, since its options are its own.
 */
const KEPT_BY: Readonly<Record<string, Display>> = {
	table: { comparisons: KEPT.comparisons, mine: KEPT.mine },
	// A number draws its course beside it, in the colours it is given.
	number: { colors: KEPT.colors, mine: KEPT.mine },
	list: { mine: KEPT.mine },
	pie: KEPT,
};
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
			"a host's own kind keeps only the ones every kind has",
			{ value: "count", keepDateRange: true },
			QUERY,
			"pie",
			{ keepDateRange: true },
		],
	])(
		"%s, keeping a host's own option, and the library's where the kind takes them",
		(_, display, after, kind, expected) => {
			const fit = { kind, before: QUERY, after };
			expect(pruned({ ...display, ...KEPT }, fit)).toEqual({ ...expected, ...KEPT_BY[kind] });
		},
	);

	it.each([
		["bar", { colors: KEPT.colors }],
		["line", { colors: KEPT.colors }],
		["table", { comparisons: KEPT.comparisons }],
		["list", {}],
	])("a %s keeps of colours and comparisons what core takes on it", (kind, expected) => {
		const { mine: _own, ...library } = KEPT;
		expect(pruned(library, { kind, before: QUERY, after: QUERY })).toEqual(expected);
	});

	it("drops comparisons once the query groups by nothing: the server refuses a table of them with no group", () => {
		const after = without(QUERY, { dimensions: [] });
		expect(pruned({ compact: true, ...KEPT }, { kind: "table", before: QUERY, after })).toEqual({
			compact: true,
			mine: KEPT.mine,
		});
	});

	it.each<[string, StoredQuery, Display]>([
		[
			"drops a comparison by a field the query now groups by, and keeps the others",
			without(QUERY, {
				dimensions: [
					{ id: "status", member: "task.status" },
					{ id: "p", member: "task.priority" },
				],
			}),
			{ comparisons: { open: ["task.owner"] } },
		],
		[
			"drops every comparison once the query reads another source",
			{ ...QUERY, source: "invoice" },
			{},
		],
	])("%s", (_, after, expected) => {
		const display = { comparisons: { done: ["task.priority"], open: ["task.owner"] } };
		expect(pruned(display, { kind: "table", before: QUERY, after })).toEqual(expected);
	});
});

/** A table widget made in code: options the builder edits, and ones it keeps as they are. */
const MADE_IN_CODE = {
	kind: "table",
	title: "Tasks",
	queries: { main: QUERY },
	display: { bars: ["count"], heat: ["share"], full: true, ...KEPT_BY["table"] },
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
		const others = { mine: KEPT.mine };
		let state = base.emptyBuilder(MADE_IN_CODE);
		state = ops.removeGroup(META, state, "status");
		expect(state.display).toEqual({ bars: ["count"], heat: ["share"], full: true, ...others });
		state = calc.removeCalc(META, state, "share");
		expect(state.display).toEqual({ bars: ["count"], full: true, ...others });
		state = base.setKind(META, state, "number");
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
