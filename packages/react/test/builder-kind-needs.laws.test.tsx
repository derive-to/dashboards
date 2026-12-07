import type { MetaResponse } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import type { BuilderState } from "../src/builder/base";
import * as base from "../src/builder/base";
import { type Need, needOf } from "../src/builder/kind-needs";
import { grainFor, RANGES } from "../src/builder/ranges";
import * as ops from "../src/builder/state";
import { META as FIXTURE } from "./fixtures";

// A kind draws what its name says, or the builder says what it still asks for. A line picked
// for one value was one bar, and a heatmap of one field one row: each looked like a chart that
// did not work. The laws: a kind that runs over time gives a lone value its dates when it is
// picked; picking the kind and picking the measure come to the same widget in either order;
// and what the builder offers for a need answers it.

const KINDS = [
	"number",
	"line",
	"bar",
	"table",
	"list",
	"area",
	"multiples",
	"heatmap",
	"funnel",
	"parts",
	"density",
	"scatter",
	"slope",
	"interval",
	"calendar",
	"chord",
	"loom",
];
const OVER_TIME = ["line", "area", "multiples"];

/** The fixture's sources, tasks with a third measure: an interval draws three values. */
const META: MetaResponse = {
	sources: FIXTURE.sources.map((s) =>
		s.name === "task"
			? {
					...s,
					measures: [
						...s.measures,
						{ id: "task.points", label: "Points", type: "decimal", aggregate: "sum" },
					],
				}
			: s,
	),
};

const empty = () => base.emptyBuilder();
const tasks = () => ops.addMeasure(META, empty(), "task.count");

/** A small world of widgets: one value, with dates and without, over time, by a field, by two, and two values. */
const WORLD: Record<string, () => BuilderState> = {
	"one value": tasks,
	"one value with no dates": () => ops.addMeasure(META, empty(), "person.count"),
	"one value over time": () => ops.setTime(META, tasks(), { grain: "week" }),
	"by a field": () => ops.addGroup(META, tasks(), "task.status"),
	"by a field over time": () =>
		ops.setTime(META, ops.addGroup(META, tasks(), "task.status"), { grain: "week" }),
	"by two fields": () =>
		ops.addGroup(META, ops.addGroup(META, tasks(), "task.status"), "task.assignee.name"),
	"two values": () => ops.addMeasure(META, tasks(), "task.hours"),
};

/** Every widget of the world under every kind, the kind picked after the widget was built. */
const CASES = Object.entries(WORLD).flatMap(([name, make]) =>
	KINDS.map((kind) => ({ name, kind, state: base.setKind(META, make(), kind) })),
);

type Case = (typeof CASES)[number];

/** The case of a kind and a widget of the world. */
function stateOf(kind: string, name: string): BuilderState {
	const found = CASES.find((c) => c.kind === kind && c.name === name);
	if (found === undefined) throw new Error(`No case for a ${kind} of ${name}.`);
	return found.state;
}

/** The cases a kind gives dates: values with dates and nothing beside them, under a kind that runs over time. */
const givenDates = (c: Case) =>
	["one value", "two values"].includes(c.name) && OVER_TIME.includes(c.kind);

/**
 * A query without the whole a number over time asks for beside its buckets (`fitWhole`), which
 * is all a kind changes of a query it does not give dates.
 */
function withoutWhole(query: BuilderState["query"]): BuilderState["query"] {
	if (query?.time === undefined) return query;
	const { whole: _whole, ...time } = query.time;
	return { ...query, time };
}

/** A field the widget does not group by yet. */
const freeField = (state: BuilderState) =>
	["task.status", "task.assignee.name", "person.name"].find(
		(field) =>
			field.startsWith(`${state.query?.source ?? ""}.`) &&
			!(state.query?.dimensions ?? []).some((d) => d.member === field),
	) ?? "";

/** A measure of the widget's source it does not show yet. */
const freeMeasure = (state: BuilderState) =>
	META.sources
		.find((s) => s.name === state.query?.source)
		?.measures.find((m) => !(state.query?.measures ?? []).some((q) => q.measure === m.id))?.id ??
	"";

/** The values a kind draws, where it draws more than one: a scatter's two, an interval's three. */
const VALUES: Readonly<Record<string, number>> = { scatter: 2, interval: 3 };

/** A case the builder can answer: any but a kind of more values than its source has measures. */
const hasSecondValue = (c: { kind: string; state: BuilderState }) =>
	(META.sources.find((s) => s.name === c.state.query?.source)?.measures.length ?? 0) >=
	(VALUES[c.kind] ?? 0);

/**
 * What the builder offers for a need, applied: dates for `time`, the whole period for `whole`, a
 * second measure for `values`, a field for the others.
 */
function answered(state: BuilderState, need: Need): BuilderState {
	if (need === "whole") return ops.setTime(META, state, { grain: "total" });
	if (need === "values") return ops.addMeasure(META, state, freeMeasure(state));
	if (need !== "time") return ops.addGroup(META, state, freeField(state));
	const range = state.query?.time?.range;
	return range === undefined ? state : ops.setTime(META, state, { grain: grainFor(range) });
}

/** The needs a widget goes through as each is answered, until it has none; at most a few. */
function needsUntilMet(given: BuilderState): Need[] {
	const needs: Need[] = [];
	let state = given;
	for (let step = 0; step < 5; step += 1) {
		const need = needOf(state.kind, state.query);
		if (need === undefined) return needs;
		needs.push(need);
		state = answered(state, need);
	}
	return [...needs, "time", "time", "time", "time"];
}

describe("law: the grain a range is first drawn at", () => {
	it("is each quick range's own", () => {
		expect(RANGES.map((quick) => grainFor(quick.range))).toEqual(RANGES.map((q) => q.grain));
	});

	it("is never finer for a longer range, whichever unit counts it", () => {
		const order = ["hour", "day", "week", "month", "quarter", "year"];
		const days = [1, 2, 3, 7, 14, 30, 45, 60, 90, 180, 365, 730, 1500, 4000, 9000];
		const grains = days.map((last) =>
			order.indexOf(grainFor({ last, unit: "day", includeCurrent: true })),
		);
		expect(grains).toEqual(grains.toSorted((a, b) => a - b));
		// A range of fixed days reads as the same number of days counted back.
		expect(grainFor({ from: "2026-01-01T00:00:00Z", to: "2026-04-01T00:00:00Z" })).toBe(
			grainFor({ last: 90, unit: "day", includeCurrent: true }),
		);
	});
});

describe("law: a kind that runs over time gives a lone value its dates", () => {
	it("when it is picked: a line, an area and small multiples of one value are drawn by the grain its range reads best at", () => {
		for (const kind of OVER_TIME) {
			const time = base.setKind(META, tasks(), kind).query?.time;
			expect(time?.grain).toBe("day");
			expect(time?.range).toEqual(tasks().query?.time?.range);
		}
	});

	it("and leaves every other widget's query as it was built, whatever kind is picked", () => {
		for (const { name, kind, state } of CASES.filter((c) => !givenDates(c)))
			expect([name, kind, withoutWhole(state.query)]).toEqual([name, kind, WORLD[name]?.().query]);
	});

	it("never again once picked: a person who then asks for the whole period keeps it", () => {
		const whole = ops.setTime(META, base.setKind(META, tasks(), "line"), { grain: "total" });
		expect(whole.query?.time?.grain).toBeUndefined();
		expect(ops.addMeasure(META, whole, "task.hours").query?.time?.grain).toBeUndefined();
		expect(needOf("line", whole.query)).toBe("time");
	});
});

describe("law: the kind and the measure, in either order", () => {
	it("come to the same widget", () => {
		for (const kind of KINDS) {
			for (const measure of ["task.count", "person.count", "invoice.revenue"]) {
				const kindFirst = ops.addMeasure(META, base.setKind(META, empty(), kind), measure);
				const measureFirst = base.setKind(META, ops.addMeasure(META, empty(), measure), kind);
				expect(kindFirst).toEqual(measureFirst);
			}
		}
	});

	it("and a kind picked with no measure yet is kept, asking for nothing", () => {
		const picked = base.setKind(META, empty(), "heatmap");
		expect([picked.kind, picked.kindSet, picked.query]).toEqual(["heatmap", true, undefined]);
		expect(KINDS.filter((kind) => needOf(kind, picked.query) !== undefined)).toEqual([]);
	});
});

/**
 * The most steps a kind's needs take: two, three for a kind of two fields or two values with no
 * time axis (a chord, a loom, a scatter), which one value over time asks for the whole period
 * and both, and four for an interval's field and two more values.
 */
const mostSteps = (kind: string) => {
	if (kind === "interval") return 4;
	return ["chord", "loom", "scatter"].includes(kind) ? 3 : 2;
};

describe("law: what a kind still asks for", () => {
	it("is answered by what the builder offers for it, in two steps at most (three for two fields or values and no time axis, four for an interval)", () => {
		// A source with fewer measures than a kind draws (a scatter two, an interval three) has none to give: only a formula can.
		const answerable = CASES.filter((c) => hasSecondValue(c));
		for (const { kind, state } of answerable)
			expect(needsUntilMet(state).length).toBeLessThanOrEqual(mostSteps(kind));
	});

	it("is nothing for a number, a table, or a kind of the host's own", () => {
		for (const { kind, state } of CASES.filter((c) => ["number", "table"].includes(c.kind)))
			expect([kind, needOf(kind, state.query)]).toEqual([kind, undefined]);
		expect(needOf("gauge", tasks().query)).toBeUndefined();
	});

	it.each([
		["bar", "one value", ["split"]],
		["list", "one value", ["split"]],
		["bar", "one value over time", []],
		["bar", "by a field", []],
		// One value with dates is given them when the kind is picked, so a line asks for nothing.
		["line", "one value", []],
		["line", "one value with no dates", ["split"]],
		["line", "by a field", ["time"]],
		["area", "by two fields", ["time"]],
		["multiples", "one value", ["split"]],
		["multiples", "by a field", ["time"]],
		["multiples", "two values", []],
		["heatmap", "one value", ["cross", "cross"]],
		["heatmap", "one value over time", ["cross"]],
		["heatmap", "by a field", ["cross"]],
		["heatmap", "by two fields", []],
		["funnel", "one value", ["steps"]],
		["funnel", "two values", []],
		["funnel", "by a field", []],
		// A funnel has no time axis: over time it would draw columns.
		["funnel", "one value over time", ["whole", "steps"]],
		["funnel", "by a field over time", ["whole"]],
		// A parts bar splits the whole period by a field's values: it has no time axis.
		["parts", "one value", ["split"]],
		["parts", "by a field", []],
		["parts", "one value over time", ["whole", "split"]],
		["parts", "by a field over time", ["whole"]],
		// A calendar is one value by day: its dates are given a day, and with none it draws bars.
		["calendar", "one value", ["time"]],
		["calendar", "one value with no dates", []],
		["calendar", "one value over time", ["time"]],
		["calendar", "by a field over time", ["time"]],
		// A density spreads records and a scatter places them: a field's values are the records,
		// over the whole period.
		["density", "one value", ["split"]],
		["density", "by a field", []],
		["density", "one value over time", ["whole", "split"]],
		["density", "by a field over time", ["whole"]],
		// A scatter places each record by two values, one across and one up.
		["scatter", "one value", ["split", "values"]],
		["scatter", "by a field", ["values"]],
		["scatter", "two values", ["split"]],
		["scatter", "one value over time", ["whole", "split", "values"]],
		["scatter", "by a field over time", ["whole", "values"]],
		// A slope ranks a field's values then and now, and an interval has a row for each: neither
		// has a time axis.
		["slope", "one value", ["split"]],
		["slope", "by a field", []],
		["slope", "one value over time", ["whole", "split"]],
		["slope", "by a field over time", ["whole"]],
		// An interval draws an estimate between a low and a high: three values.
		["interval", "one value", ["split", "values", "values"]],
		["interval", "by a field", ["values", "values"]],
		["interval", "two values", ["split", "values"]],
		["interval", "one value over time", ["whole", "split", "values", "values"]],
		["interval", "by a field over time", ["whole", "values", "values"]],
		// A chord and a loom draw what moved from one field's values to another's, over the
		// whole period: two fields, no time axis.
		["chord", "one value", ["cross", "cross"]],
		["chord", "by a field", ["cross"]],
		["chord", "by two fields", []],
		["chord", "one value over time", ["whole", "cross", "cross"]],
		["chord", "by a field over time", ["whole", "cross"]],
		["loom", "one value", ["cross", "cross"]],
		["loom", "by a field", ["cross"]],
		["loom", "by two fields", []],
		["loom", "one value over time", ["whole", "cross", "cross"]],
		["loom", "by a field over time", ["whole", "cross"]],
	])("a %s of %s", (kind, name, needs) => {
		expect(needsUntilMet(stateOf(kind, name))).toEqual(needs);
	});
});
