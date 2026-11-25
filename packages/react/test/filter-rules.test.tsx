import type { Control } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { filterRules as r } from "../src/index";

const status: r.FilterControl = {
	id: "status",
	label: "Status",
	kind: "filter",
	member: "task.status",
	ops: ["equals", "in", "notEquals", "notIn", "set", "notSet"],
	values: ["todo", "review", "done"],
	multi: true,
};
const date: r.DateControl = {
	id: "range",
	label: "Created",
	kind: "date_range",
	presets: [
		{ last: 7, unit: "day", includeCurrent: true },
		{ last: 90, unit: "day", includeCurrent: true },
	],
};

describe("picking values", () => {
	it("adds, removes and turns many values into one pick", () => {
		const one = r.toggled(status, undefined, "done");
		expect(one).toEqual({ op: "equals", values: ["done"] });
		const two = r.toggled(status, one, "review");
		expect(two).toEqual({ op: "in", values: ["done", "review"] });
		expect(r.toggled(status, r.toggled(status, two, "done"), "review")).toBeUndefined();
	});

	it("lets None stand alone, and keeps is not when values change", () => {
		const none = r.toggled(status, { op: "in", values: ["done", "todo"] }, null);
		expect(none).toEqual({ op: "notSet", values: [] });
		expect(r.toggled(status, none, "done")).toEqual({ op: "equals", values: ["done"] });
		const not = r.flipped(status, { op: "equals", values: ["done"] }, true);
		expect(not).toEqual({ op: "notEquals", values: ["done"] });
		expect(r.toggled(status, not, "todo")).toEqual({ op: "notIn", values: ["done", "todo"] });
		expect(r.flipped(status, { op: "notSet", values: [] }, true)).toEqual({
			op: "set",
			values: [],
		});
	});

	it("replaces the value of a single-value filter", () => {
		const single = { ...status, multi: false };
		expect(r.toggled(single, { op: "equals", values: ["done"] }, "todo")).toEqual({
			op: "equals",
			values: ["todo"],
		});
	});
});

describe("operators the control allows", () => {
	const onlyIs = { ...status, ops: ["equals", "in"] as r.FilterControl["ops"] };
	const oneAtATime = { ...status, ops: ["equals", "notEquals"] as r.FilterControl["ops"] };

	it("never says is not, or is not None, where the control cannot", () => {
		const pick = { op: "equals" as const, values: ["done"] };
		expect(r.canFlip(onlyIs, pick)).toBe(false);
		expect(r.flipped(onlyIs, pick, true)).toEqual(pick);
		const none = { ...status, ops: ["equals", "notSet"] as r.FilterControl["ops"] };
		expect(r.canFlip(none, { op: "notSet", values: [] })).toBe(false);
		expect(r.nonePick(none, true)).toBeUndefined();
	});

	it("keeps one value where the control has no in", () => {
		const one = r.toggled(oneAtATime, undefined, "done");
		expect(r.toggled(oneAtATime, one, "todo")).toEqual({ op: "equals", values: ["todo"] });
	});
});

describe("numbers", () => {
	it("takes finite numbers only, and a range only where the control has between", () => {
		expect(r.numberDraft("1e309", "").problem).toBe("notNumbers");
		expect(r.numberDraft("Infinity", "").problem).toBe("notNumbers");
		expect(r.numberDraft("2", "8", ["gte", "lt"]).problem).toBe("oneBound");
		expect(r.numberSides(["gte"])).toEqual({ min: true, max: false, exact: false });
	});

	it("says every operator as it is", () => {
		expect(r.numberText({ op: "gt", values: [2] }, "h")).toBe("> 2 h");
		expect(r.numberText({ op: "lte", values: [8] }, "")).toBe("≤ 8");
		expect(r.numberText({ op: "equals", values: [4] }, "h")).toBe("= 4 h");
	});

	it("offers quick picks the control's operators allow", () => {
		expect(r.numberPresets([2, 8], "h", ["gte"]).map((p) => p.kind)).toEqual(["over"]);
	});

	it("reads a min and max, or says why not", () => {
		expect(r.numberDraft("2", "8")).toEqual({ pick: { op: "between", values: [2, 8] } });
		expect(r.numberDraft("2", "")).toEqual({ pick: { op: "gte", values: [2] } });
		expect(r.numberDraft("", "8")).toEqual({ pick: { op: "lt", values: [8] } });
		expect(r.numberDraft("", "")).toEqual({});
		expect(r.numberDraft("9", "2").problem).toBe("minOverMax");
		expect(r.numberDraft("x", "").problem).toBe("notNumbers");
	});

	it("offers the model's buckets as quick picks", () => {
		expect(r.numberPresets([2, 8], "h").map((p) => p.label)).toEqual([
			"Under 2 h",
			"2 to 8 h",
			"8 h or more",
		]);
	});
});

describe("dates", () => {
	it("sends plain days with the end excluded, whatever the viewer's zone", () => {
		const first = r.fromIsoDay("2026-10-01");
		const last = r.fromIsoDay("2026-10-31");
		expect(r.daysPick(first, last)).toEqual({ from: "2026-10-01", to: "2026-11-01" });
		const back = r.explicitDays({ from: "2026-10-01", to: "2026-11-01" });
		expect(r.isoDay(back.first)).toBe("2026-10-01");
		expect(r.isoDay(back.last)).toBe("2026-10-31");
	});

	it("names relative ranges the way people say them", () => {
		expect(r.relativeLabel({ last: 1, unit: "day", includeCurrent: true })).toBe("Today");
		expect(r.relativeLabel({ last: 1, unit: "month", includeCurrent: true })).toBe("This month");
		expect(r.relativeLabel({ last: 1, unit: "month", includeCurrent: false })).toBe("Last month");
		expect(r.relativeLabel({ last: 7, unit: "day", includeCurrent: true })).toBe("Last 7 days");
		expect(r.relativeLabel({ last: 3, unit: "month", includeCurrent: false })).toBe(
			"Previous 3 months",
		);
	});
});

describe("the Filter menu", () => {
	const known = { status: ["todo", "review", "done", null] };

	it("reads a field and a value from a few letters", () => {
		const [hit] = r.suggest({ filters: [status], date, known, query: "stat rev" });
		expect(hit).toMatchObject({ kind: "value", value: "review", negative: false });
		const [not] = r.suggest({ filters: [status], date, known, query: "status not done" });
		expect(not).toMatchObject({ kind: "value", value: "done", negative: true });
	});

	it("finds a date preset, in the host's words", () => {
		const [hit] = r.suggest({ filters: [status], date, known, query: "last 90" });
		expect(hit).toMatchObject({ kind: "date", range: { last: 90 } });
		const german = () => "Letzte Tage";
		expect(
			r.suggest({ filters: [status], date, known, query: "letzte", dateText: german }),
		).toHaveLength(2);
	});

	it("merges a suggestion into what is picked", () => {
		const picks = { status: { op: "equals" as const, values: ["done"] } };
		const s = { kind: "value" as const, control: status, value: "todo", negative: false };
		expect(r.suggestionPick(s, picks)).toEqual({ op: "in", values: ["done", "todo"] });
	});
});

describe("dates in a zone", () => {
	it("knows today in the dashboard's zone, not the viewer's", () => {
		const now = new Date("2026-11-15T02:00:00Z");
		expect(r.isoDay(r.todayIn("America/Los_Angeles", now))).toBe("2026-11-14");
		expect(r.isoDay(r.todayIn("Asia/Tokyo", now))).toBe("2026-11-15");
	});

	it("writes explicit days in the given locale", () => {
		expect(r.rangeLabel({ from: "2026-10-01", to: "2026-10-11" }, "de-DE")).toContain("Okt");
	});

	it("reads times as core reads them: no 30 February rolled into March", () => {
		const label = r.rangeLabel(
			{ from: "2026-02-30T00:00:00Z", to: "2026-03-02T00:00:00Z" },
			"en-US",
		);
		expect(label).toMatch(/^2026-02-30T00:00:00Z – \w/u);
	});
});

describe("menu grammar", () => {
	it("reads the host's words for not and dates", () => {
		const grammar = { not: ["nicht"], skip: ["ist"], dates: ["datum"] };
		const known = { status: ["done"] };
		const [hit] = r.suggest({ filters: [status], known, query: "status nicht done", grammar });
		expect(hit).toMatchObject({ value: "done", negative: true });
		expect(r.matchingFields([date], "datum", grammar.dates)).toHaveLength(1);
	});
});

describe("undo", () => {
	it("says what a change removed", () => {
		const controls: Control[] = [status, date];
		const week = { last: 7, unit: "day", includeCurrent: true } as const;
		const before = { status: { op: "equals" as const, values: ["done"] }, range: week };
		expect(r.changeText(controls, before, { range: week })).toBe("Status filter removed");
		expect(r.changeText(controls, before, {})).toBe("Filters cleared");
		expect(r.changeText(controls, {}, before)).toBeUndefined();
		expect(r.removedOf(controls, before, {})).toEqual({
			labels: ["Status", "Created"],
			cleared: true,
		});
	});
});

describe("operator words", () => {
	it("reads one value as is, many as is any of, and flips", () => {
		expect(r.pickOpWord({ op: "equals", values: ["a"] })).toBe("isWord");
		expect(r.pickOpWord({ op: "in", values: ["a", "b"] })).toBe("isAnyOf");
		expect(r.pickOpWord({ op: "in", values: ["a", "b"] }, true)).toBe("isNoneOf");
		expect(r.pickOpWord({ op: "notSet", values: [] }, true)).toBe("isNotWord");
	});

	it("reads a number pick back into min and max", () => {
		expect(r.numberBounds({ op: "between", values: [2, 8] })).toEqual({ min: "2", max: "8" });
		expect(r.numberBounds({ op: "lt", values: [8] })).toEqual({ min: "", max: "8" });
		expect(r.numberBounds()).toEqual({ min: "", max: "" });
	});
});

describe("finding a field", () => {
	const project = { ...status, id: "project", label: "Project" };
	const projectTeam = { ...status, id: "projectTeam", label: "Project team" };
	it("matches every word and puts the closest label first", () => {
		expect(r.matchingFields([project, projectTeam], "project team").map((c) => c.id)).toEqual([
			"projectTeam",
		]);
		expect(r.matchingFields([projectTeam, project], "proj").map((c) => c.id)).toEqual([
			"projectTeam",
			"project",
		]);
		expect(r.matchingFields([projectTeam, project], "project").map((c) => c.id)).toEqual([
			"project",
			"projectTeam",
		]);
		expect(r.matchingFields([date], "when")).toHaveLength(1);
	});
});

it("distinguishes an empty string from an unset value in the filter", () => {
	expect(r.listText(status, ["", null])).toBe("Empty text, None");
});
