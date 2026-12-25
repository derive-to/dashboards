import { toWire } from "@derive-to/dashboards-core";
import { parseWireQuery } from "@derive-to/dashboards-core/schema";
import { describe, expect, it } from "vitest";
import * as base from "../src/builder/base";
import * as calc from "../src/builder/calc";
import { offers } from "../src/builder/display";
import * as entries from "../src/builder/entries";
import { labelOf } from "../src/builder/labels";
import { fieldOptions, measureOptions } from "../src/builder/options";
import * as ops from "../src/builder/state";

const b = { ...base, ...calc, ...entries, ...ops, labelOf };

import { META } from "./fixtures";

function must<T>(value: T | undefined): T {
	if (value === undefined) throw new Error("Expected a value.");
	return value;
}

const start = () => b.addMeasure(META, b.emptyBuilder(), "task.count");
type Held = ReturnType<typeof start>;
const measureIds = (state: Held) => (state.query?.measures ?? []).map((m) => m.id);
const calcsOf = (state: Held) => state.query?.calc ?? [];

describe("the builder's state", () => {
	it("starts a query on the first measure's source, over its time field's last 7 days", () => {
		const state = start();
		expect(state.query).toEqual({
			kind: "aggregate",
			source: "task",
			measures: [{ id: "count", measure: "task.count" }],
			time: { dimension: "task.createdAt", range: { last: 7, unit: "day", includeCurrent: true } },
		});
		expect([state.title, state.kind]).toEqual(["Tasks", "number"]);
	});

	it("follows the query with its title and kind until the person sets them", () => {
		let state = b.addGroup(META, start(), "task.assignee.name");
		expect([state.title, state.kind]).toEqual(["Tasks by assignee name", "bar"]);
		expect(state.query?.dimensions).toEqual([
			{ id: "name", member: "task.assignee.name", limit: 10, other: true },
		]);
		state = b.setTime(META, b.removeGroup(META, state, "name"), { grain: "week" });
		expect([state.title, state.kind]).toEqual(["Tasks per week", "line"]);
		state = b.setTitle(META, b.setKind(META, state, "bar"), "Weekly tasks");
		state = b.setTime(META, state, { grain: "month" });
		expect([state.title, state.kind]).toEqual(["Weekly tasks", "bar"]);
	});

	it("keeps Other on one group: the newest, which splits the others, unless moved", () => {
		let state = b.addGroup(META, start(), "task.status");
		state = b.addGroup(META, state, "task.assignee.name");
		expect(state.query?.dimensions?.map((d) => d.other)).toEqual([false, true]);
		expect(state.query?.total).toBe(true);
		state = b.cutGroup(META, state, "status", { other: true });
		expect(state.query?.dimensions?.map((d) => d.other)).toEqual([true, false]);
	});

	it("offers only the calculations that fit, and a change brings its comparison", () => {
		expect(b.presetsFor(start().query)).toEqual(["share", "change", "difference"]);
		expect(b.presetsFor(b.addCalc(META, start(), "share").query)).toEqual(["change", "difference"]);
		const weekly = b.setTime(META, start(), { grain: "week" });
		expect(b.presetsFor(weekly.query)).toEqual(["share", "bucketShare"]);
		expect(b.addCalc(META, weekly, "change")).toBe(weekly);
		const removed = b.setTime(META, b.addCalc(META, start(), "change"), { grain: "week" });
		expect(removed.query?.calc).toEqual([]);
		expect(removed.removed).toEqual(["Change in tasks"]);
		const uncompared = b.setTime(META, b.addCalc(META, start(), "difference"), { compare: "none" });
		expect([uncompared.query?.calc, uncompared.removed]).toEqual([[], ["Difference in tasks"]]);
		expect(
			b.setTime(META, removed, { range: { last: 7, unit: "day", includeCurrent: true } }).removed,
		).toBeUndefined();
		const changed = b.addCalc(META, start(), "change");
		expect(changed.query?.time?.compare).toBe("previous_period");
		expect(changed.query?.calc?.[0]).toMatchObject({
			id: "change",
			label: "Change in tasks",
			format: "percent",
		});
	});

	it("starts a group that splits the chart at as many values as there are series colours", () => {
		const limits = (state: ReturnType<typeof start>) =>
			state.query?.dimensions?.map((d) => [d.limit, d.other]);
		const grouped = b.addGroup(META, start(), "task.status");
		expect(limits(grouped)).toEqual([[10, true]]);
		expect(limits(b.addGroup(META, grouped, "task.priority"))).toEqual([
			[10, false],
			[6, true],
		]);
		const overTime = b.setTime(META, start(), { grain: "week" });
		expect(limits(b.addGroup(META, overTime, "task.status"))).toEqual([[6, true]]);
		// Grouped first, then drawn over time: the same chart, the same cut, unless one was picked.
		const split = b.setTime(META, grouped, { grain: "week" });
		expect(limits(split)).toEqual([[6, true]]);
		expect(limits(b.setTime(META, split, { grain: "total" }))).toEqual([[10, true]]);
		const picked = b.cutGroup(META, grouped, "status", { limit: 20 });
		expect(limits(b.setTime(META, picked, { grain: "week" }))).toEqual([[20, true]]);
	});

	it("removes what read a measure when the measure goes, and a new source starts over", () => {
		let state = b.addMeasure(META, start(), "task.hours");
		state = b.addGroup(META, state, "task.status");
		state = b.cutGroup(META, state, "status", { rankBy: { by: "hours", dir: "desc" } });
		state = b.addCalc(META, state, "share");
		const shareOfTasks = state.query?.calc?.[0];
		expect(shareOfTasks?.formula).toEqual(expect.objectContaining({ op: "*" }));
		state = b.removeMeasure(META, state, "hours");
		expect(state.query?.dimensions?.[0]).toEqual({
			id: "status",
			member: "task.status",
			limit: 10,
			other: true,
		});
		state = b.removeMeasure(META, state, "count");
		expect(state.query).toBeUndefined();
		const other = b.addMeasure(META, start(), "invoice.revenue");
		expect(other.query?.source).toBe("invoice");
		expect(other.query?.measures).toEqual([{ id: "revenue", measure: "invoice.revenue" }]);
	});

	it("builds a query the server accepts, every part of it", () => {
		let state = b.addMeasure(META, start(), "task.hours");
		state = b.addGroup(META, state, "task.status");
		state = b.addGroup(META, state, "task.assignee.name");
		state = b.moveGroup(META, state, "name", 0);
		state = b.addFilter(META, state, { member: "task.status", op: "notIn", values: ["done"] });
		state = b.addCalc(META, state, "share");
		state = b.addCalc(META, state, "change");
		const widget = b.widgetOf(state);
		const query = widget?.queries.main;
		expect(query?.dimensions?.map((d) => d.member)).toEqual(["task.assignee.name", "task.status"]);
		expect(parseWireQuery(toWire(must(query)).wire)).toMatchObject({ ok: true });
	});

	it("lists measures by source and fields one join away, time fields apart", () => {
		expect(measureOptions(META).map((o) => [o.group, o.label, o.hint])).toEqual([
			["Task", "Tasks", undefined],
			["Task", "Hours logged", undefined],
			["Person", "People", undefined],
			["Invoice", "Revenue", "USD"],
		]);
		expect(fieldOptions(META, "task").map((o) => o.id)).toEqual([
			"task.status",
			"task.assignee.name",
		]);
		expect(fieldOptions(META, "task", "time").map((o) => o.id)).toEqual(["task.createdAt"]);
		expect(b.labelOf(META, "task.assignee.name")).toBe("Assignee › Name");
	});

	it("offers no field to group by that Breakdown never offers, and no member that asks for a parameter", () => {
		const [task, ...others] = META.sources;
		const meta = {
			sources: [
				{
					...must(task),
					measures: [
						...must(task).measures,
						{
							id: "task.kept",
							label: "Kept field",
							type: "number" as const,
							params: { key: "string" as const },
						},
					],
					dimensions: [
						...must(task).dimensions,
						{ id: "task.body", label: "Body", type: "string" as const, drill: false as const },
						{
							id: "task.custom",
							label: "Custom",
							type: "string" as const,
							params: { key: "string" as const },
						},
					],
				},
				...others,
			],
		};
		const ids = (use: "group" | "filter") => fieldOptions(meta, "task", use).map((o) => o.id);
		expect(ids("group")).toEqual(["task.status", "task.assignee.name"]);
		expect(ids("filter")).toEqual(["task.status", "task.body", "task.assignee.name"]);
		expect(measureOptions(meta).map((o) => o.id)).not.toContain("task.kept");
	});

	it("never shows an id core's parseMemberId refuses as a field", () => {
		expect(b.labelOf(META, "task.assignee.name.extra")).toBe("task.assignee.name.extra");
		const odd = { id: "person..name", label: "Odd", type: "string" as const };
		// The first "person" is the one a join finds.
		const person = { name: "person", label: "Person", measures: [], dimensions: [odd], joins: [] };
		const meta = { ...META, sources: [person, ...META.sources] };
		expect(fieldOptions(meta, "task").map((o) => o.id)).toEqual(["task.status"]);
	});
});

describe("a measure of another source", () => {
	it("starts its own query over the dates and grain the widget read; the old source's fields go", () => {
		const range = { last: 30, unit: "day", includeCurrent: true } as const;
		const before = b.setTime(META, b.addGroup(META, start(), "task.status"), {
			grain: "week",
			range,
		});
		const after = b.addMeasure(META, before, "invoice.revenue");
		expect(after.query?.source).toBe("invoice");
		expect(after.query?.time).toEqual({ dimension: "invoice.issuedOn", range, grain: "week" });
		expect(after.query).not.toHaveProperty("dimensions.0");
	});
});

describe("a kind with no time axis", () => {
	const weeklyBars = () => b.setTime(META, b.setKind(META, start(), "bar"), { grain: "week" });

	it("reads the whole period when it is picked for a widget over time", () => {
		for (const kind of ["scatter", "parts", "funnel", "chord"]) {
			const picked = b.pickKind(META, weeklyBars(), kind);
			expect([kind, picked.query?.time?.grain]).toEqual([kind, undefined]);
			expect(picked.query?.time?.range).toEqual(weeklyBars().query?.time?.range);
		}
	});

	it("takes nothing from the kind picked after it", () => {
		const bars = b.setDisplay(META, weeklyBars(), "valueLabels", true);
		const tried = ["funnel", "scatter", "table"].reduce((s, k) => b.pickKind(META, s, k), bars);
		expect(b.pickKind(META, tried, "bar")).toEqual(bars);
		expect(b.pickKind(META, tried, "line").query).toEqual(b.pickKind(META, bars, "line").query);
	});

	it("keeps the words and any other change made while it was picked", () => {
		const funnel = b.pickKind(META, weeklyBars(), "funnel");
		expect(b.pickKind(META, b.setTitle(META, funnel, "Mine"), "bar")).toEqual(
			b.setTitle(META, weeklyBars(), "Mine"),
		);
		const grouped = b.addGroup(META, funnel, "task.status");
		expect(b.pickKind(META, grouped, "bar").query).toMatchObject({
			dimensions: [{ member: "task.status" }],
		});
		expect(b.pickKind(META, grouped, "bar").query?.time?.grain).toBeUndefined();
	});

	it("leaves the dates of a kind drawn over them", () => {
		expect(b.pickKind(META, weeklyBars(), "line").query?.time?.grain).toBe("week");
		expect(b.pickKind(META, weeklyBars(), "bar").query?.time?.grain).toBe("week");
	});
});

describe("a number over time asks for its whole", () => {
	const weeklyNumber = () => b.setTime(META, b.setKind(META, start(), "number"), { grain: "week" });

	it("asks for the whole range beside the weeks when a number has a grain", () => {
		const state = weeklyNumber();
		expect(state.query?.time).toMatchObject({ grain: "week", whole: true });
		expect(parseWireQuery(toWire(must(state.query)).wire)).toMatchObject({ ok: true });
		// Another change to the time keeps it.
		const monthly = b.setTime(META, state, { grain: "month" });
		expect(monthly.query?.time?.whole).toBe(true);
	});

	it("drops it when the kind changes away from number, or the grain goes", () => {
		expect(b.setKind(META, weeklyNumber(), "line").query?.time?.whole).toBeUndefined();
		const total = b.setTime(META, weeklyNumber(), { grain: "total" });
		expect(total.query?.time).not.toHaveProperty("whole");
		expect(
			b.setKind(META, b.setKind(META, weeklyNumber(), "line"), "number").query?.time?.whole,
		).toBe(true);
	});

	it("never asks for it on a number with no grain or on another kind", () => {
		expect(start().query?.time).not.toHaveProperty("whole");
		const table = b.setTime(META, b.setKind(META, start(), "table"), { grain: "week" });
		expect(table.query?.time).not.toHaveProperty("whole");
		// A kind that follows the query: a grain makes it a line, which has no whole.
		expect(b.setTime(META, start(), { grain: "week" }).query?.time).not.toHaveProperty("whole");
	});

	it("leaves a widget opened from code as it was until a change touches its time or kind", () => {
		const time = {
			dimension: "task.createdAt",
			range: { last: 7, unit: "day", includeCurrent: true },
			grain: "week",
		} as const;
		const query = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "count", measure: "task.count" }],
			time,
		} as const;
		const opened = b.emptyBuilder({ kind: "number", title: "Tasks", queries: { main: query } });
		const grouped = b.addMeasure(META, opened, "task.hours");
		expect(grouped.query?.time).toEqual(time);
		expect(b.setTime(META, grouped, { grain: "day" }).query?.time?.whole).toBe(true);
	});
});

describe("the builder's entries", () => {
	it("adds a measure the query already has again, as a second slice with an id of its own", () => {
		const twice = b.addMeasure(META, start(), "task.count");
		expect(twice.query?.measures).toEqual([
			{ id: "count", measure: "task.count" },
			{ id: "count2", measure: "task.count" },
		]);
	});

	it("keeps an order written behind the first when the first is changed or cleared", () => {
		const grouped = b.addGroup(META, start(), "task.status");
		const query = must(grouped.query);
		const later = { id: "o2", by: "status", dir: "asc" as const };
		const two = b.withQuery(META, grouped, {
			...query,
			order: [{ id: "o1", by: "count", dir: "desc" }, later],
		});
		const changed = b.setOrder(META, two, { by: "count", dir: "asc" });
		expect(changed.query?.order).toEqual([{ id: "o1", by: "count", dir: "asc" }, later]);
		expect(b.setOrder(META, two, undefined).query?.order).toEqual([later]);
	});

	it("keeps no more rows than a query may ask for", () => {
		const grouped = b.addGroup(META, start(), "task.status");
		expect(b.setLimit(META, grouped, 20_000).query?.limit).toBe(entries.ROWS_MOST);
		expect(b.setLimit(META, grouped, 0).query?.limit).toBeUndefined();
	});
});

describe("a Total row", () => {
	it("is asked when grouping, but not by a field whose values have no total", () => {
		expect(b.addGroup(META, start(), "task.status").query?.total).toBe(true);
		const task = must(META.sources[0]);
		const status = { ...must(task.dimensions[0]), total: false as const };
		const noTotal = {
			...META,
			sources: [
				{ ...task, dimensions: [status, ...task.dimensions.slice(1)] },
				...META.sources.slice(1),
			],
		};
		const grouped = b.addGroup(noTotal, start(), "task.status");
		expect(grouped.query).not.toHaveProperty("total");
		// A field one join away says so too; and with it gone, the Total row comes back.
		const both = b.addGroup(noTotal, grouped, "task.assignee.name");
		expect(both.query).not.toHaveProperty("total");
		const back = b.removeGroup(noTotal, both, "status");
		expect(back.query?.total).toBe(true);
	});

	it("stays off where the query was written with none, whichever group goes", () => {
		const two = b.addGroup(META, b.addGroup(META, start(), "task.status"), "task.assignee.name");
		const { total: _total, ...written } = must(two.query);
		const authored = { ...two, query: written };
		expect(b.removeGroup(META, authored, "status").query).not.toHaveProperty("total");
		// Written off on purpose, it stays off whichever group goes.
		const off = { ...two, query: { ...written, total: false } };
		expect(b.removeGroup(META, off, "status").query?.total).toBe(false);
	});
});

describe("how a measure's values are written", () => {
	it("keeps the places and unit asked for, drops places when cleared, and keeps them in range", () => {
		const id = "count";
		const set = b.writeMeasure(META, start(), id, { places: 2, durationUnit: "hour" });
		expect(set.query?.measures[0]).toMatchObject({ id, places: 2, durationUnit: "hour" });
		expect(b.widgetOf(set)?.queries.main?.measures[0]).toMatchObject({ places: 2 });
		const cleared = b.writeMeasure(META, set, id, { places: undefined });
		expect(cleared.query?.measures[0]).toMatchObject({ durationUnit: "hour" });
		expect(cleared.query?.measures[0]).not.toHaveProperty("places");
		expect(b.writeMeasure(META, set, id, { places: 9 }).query?.measures[0]?.places).toBe(6);
		expect(b.writeMeasure(META, set, id, { places: -1 }).query?.measures[0]?.places).toBe(0);
	});
});

describe("a group's empty values", () => {
	it("are hidden by a has-a-value condition on its field, and shown again without it", () => {
		const grouped = b.addGroup(META, start(), "task.status");
		const hidden = b.hideEmpty(META, grouped, { member: "task.status", hidden: true });
		expect(hidden.query?.filters).toEqual({
			id: "filters",
			all: [{ id: "f1", member: "task.status", op: "set", values: [] }],
		});
		const shown = b.hideEmpty(META, hidden, { member: "task.status", hidden: false });
		expect(shown.query?.filters).toBeUndefined();
	});

	it("narrow a filter whose parts match by any, never widen it", () => {
		const grouped = b.addGroup(META, start(), "task.status");
		const one = b.addFilter(META, grouped, { member: "task.status", op: "in", values: ["done"] });
		const two = b.addFilter(META, one, { member: "task.status", op: "in", values: ["open"] });
		const either = b.setFilterMode(META, two, { mode: "any" });
		const hidden = b.hideEmpty(META, either, { member: "task.status", hidden: true });
		const top = hidden.query?.filters;
		expect(top).toMatchObject({ id: "filters", all: [{ any: [{}, {}] }, { op: "set" }] });
		expect(b.hidesEmpty(must(hidden.query), "task.status")).toBe(true);
		expect(b.hidesEmpty(must(either.query), "task.status")).toBe(false);
	});
});

describe("a figure typed for a display option", () => {
	it("is offered for a number of one measure, and never touches a calc a person made", () => {
		const one = b.setKind(META, start(), "number");
		const offered = offers("number", one.query).map((o) => o.name);
		expect(offered).toContain("target");
		const own = b.addFormula(META, one, { label: "Ninety", formula: { lit: 90 } });
		const picked = b.setDisplay(META, own, "target", "Ninety");
		expect(b.figureOf(picked, "target")).toBeUndefined();
		const typed = b.setFigure(META, picked, { option: "target", figure: 50, label: "Target" });
		expect(typed.query?.calc?.map((c) => [c.id, c.formula])).toEqual([
			["Ninety", { lit: 90 }],
			["target__figure", { lit: 50 }],
		]);
		const cleared = b.setFigure(META, typed, {
			option: "target",
			figure: undefined,
			label: "Target",
		});
		expect(cleared.query?.calc?.map((c) => c.id)).toEqual(["Ninety"]);
		// Clearing the figure's field while the option names a person's calc changes nothing.
		expect(b.setFigure(META, picked, { option: "target", figure: undefined, label: "T" })).toBe(
			picked,
		);
	});

	it("leaves a calc a person named like a figure alone, and offers no figure to sort or build on", () => {
		const one = b.setKind(META, start(), "number");
		const own = b.addFormula(META, one, { label: "Target figure", formula: { lit: 90 } });
		const typed = b.setFigure(META, own, { option: "target", figure: 50, label: "Target" });
		const cleared = b.setFigure(META, typed, { option: "target", figure: undefined, label: "T" });
		expect(typed.query?.calc?.map((c) => c.id)).toEqual(["Target_figure", "target__figure"]);
		// The figure is its option's alone: it gives no other option a second value to pick.
		const alone = b.setFigure(META, one, { option: "target", figure: 50, label: "Target" });
		expect(offers("number", alone.query).map((o) => o.name)).not.toContain("secondary");
		expect(cleared.query?.calc?.map((c) => c.id)).toEqual(["Target_figure"]);
	});

	it("never takes a host's calc of a figure's id for one: it types beside it and leaves it", () => {
		const one = b.setKind(META, start(), "number");
		const authored = { id: "target__figure", label: "Authored budget", formula: { lit: 17 } };
		const held = { ...one, query: { ...one.query, calc: [authored] } } as typeof one;
		expect(b.figureOf(held, "target")).toBeUndefined();
		const typed = b.setFigure(META, held, { option: "target", figure: -5, label: "Target" });
		expect(typed.query?.calc?.map((c) => [c.id, c.formula])).toEqual([
			["target__figure", { lit: 17 }],
			["target__figure_2", { lit: -5 }],
		]);
		expect(b.figureOf(typed, "target")).toBe(-5);
		const cleared = b.setFigure(META, typed, { option: "target", figure: undefined, label: "T" });
		expect(cleared.query?.calc).toEqual([authored]);
		const bar = b.setKind(META, typed, "table");
		expect(bar.query?.calc?.map((c) => c.id)).toEqual(["target__figure"]);
	});

	it("never overwrites a host's number under a figure's id that the target already names", () => {
		const one = b.setKind(META, start(), "number");
		const authored = { id: "target__figure", label: "Authored budget", formula: { lit: 17 } };
		const held = {
			...one,
			query: { ...one.query, calc: [authored] },
			display: { target: "target__figure" },
		} as unknown as typeof one;
		expect(b.figureOf(held, "target")).toBeUndefined();
		const typed = b.setFigure(META, held, { option: "target", figure: -5, label: "Target" });
		expect(calcsOf(typed).map((c) => [c.id, c.formula])).toEqual([
			["target__figure", { lit: 17 }],
			["target__figure_2", { lit: -5 }],
		]);
		const cleared = b.setFigure(META, typed, { option: "target", figure: undefined, label: "T" });
		expect(calcsOf(cleared)).toEqual([authored]);
	});

	it("never takes a host's number read beside an entry for a typed figure", () => {
		const one = b.setKind(META, start(), "number");
		const n = String(measureIds(one)[0]);
		const authored = { id: "target__figure", label: "Budget", formula: { lit: 17 }, readsAs: n };
		const held = {
			...one,
			query: { ...one.query, calc: [authored] },
			display: { target: "target__figure" },
		} as unknown as typeof one;
		const typed = b.setFigure(META, held, { option: "target", figure: -5, label: "Target" });
		expect(calcsOf(typed).map((c) => [c.id, c.formula])).toEqual([
			["target__figure", { lit: 17 }],
			["target__figure_2", { lit: -5 }],
		]);
		expect(calcsOf(b.setKind(META, typed, "table")).map((c) => c.id)).toEqual(["target__figure"]);
		// Its entry gone, a host's calc keeps what it says.
		const two = b.addMeasure(META, held, "task.hours");
		const hours = String(measureIds(two)[1]);
		const beside = {
			...two,
			query: { ...two.query, calc: [{ ...authored, readsAs: hours }] },
		} as unknown as typeof one;
		expect(calcsOf(b.removeMeasure(META, beside, hours)).map((c) => c.readsAs)).toEqual([hours]);
	});

	it("keeps a host's formula under a figure's id when its option stops naming it", () => {
		const one = b.setKind(META, start(), "number");
		const formula = { op: "*" as const, args: [{ ref: String(measureIds(one)[0]) }, { lit: 2 }] };
		const authored = { id: "target__figure", label: "Twice", formula };
		const held = {
			...one,
			query: { ...one.query, calc: [authored] },
			display: { target: "target__figure" },
		} as unknown as typeof one;
		const unnamed = b.setDisplay(META, held, "target", undefined);
		expect(calcsOf(unnamed).map((c) => c.id)).toEqual(["target__figure"]);
	});

	it("reads a figure beside the first measure left once its own is removed", () => {
		const two = b.addMeasure(META, b.setKind(META, start(), "number"), "task.hours");
		const [first, second] = measureIds(two).map(String);
		expect(measureIds(two)).toHaveLength(2);
		const typed = b.setFigure(META, two, {
			option: "target",
			figure: 5,
			label: "Target",
			readsAs: second,
		});
		expect(calcsOf(typed).map((c) => c.readsAs)).toEqual([second]);
		const left = b.removeMeasure(META, typed, String(second));
		expect(measureIds(left)).toEqual([first]);
		expect(calcsOf(left).map((c) => c.readsAs)).toEqual([first]);
	});

	it("treats the same parameters in another order as the same ask", () => {
		const grouped = b.addGroup(META, start(), "task.custom", { params: { a: "1", b: "2" } });
		const again = b.addGroup(META, grouped, "task.custom", { params: { b: "2", a: "1" } });
		expect(again.query?.dimensions).toHaveLength(1);
	});
});

describe("a line compared with a period", () => {
	const line = () => b.setKind(META, b.setTime(META, start(), { grain: "week" }), "line");
	const between = (state: Held) => state.display?.["between"];

	it("is drawn with it: picking a comparison fills the line to its period before", () => {
		const compared = b.setTime(META, line(), { compare: "previous_period" });
		expect(between(compared)).toEqual(["count"]);
	});

	it("drops that fill with the comparison", () => {
		const compared = b.setTime(META, line(), { compare: "previous_period" });
		expect(between(b.setTime(META, compared, { compare: "none" }))).toBeUndefined();
	});

	it("leaves split lines and other kinds as they are", () => {
		const split = b.addGroup(META, line(), "task.assignee.name");
		const splitKind = b.setKind(META, split, "line");
		expect(between(b.setTime(META, splitKind, { compare: "previous_period" }))).toBeUndefined();
		const bars = b.setKind(META, line(), "bar");
		expect(between(b.setTime(META, bars, { compare: "previous_period" }))).toBeUndefined();
	});
});
