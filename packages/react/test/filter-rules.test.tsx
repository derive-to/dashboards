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
		const not = r.flipped({ op: "equals", values: ["done"] }, true);
		expect(not).toEqual({ op: "notEquals", values: ["done"] });
		expect(r.toggled(status, not, "todo")).toEqual({ op: "notIn", values: ["done", "todo"] });
		expect(r.flipped({ op: "notSet", values: [] }, true)).toEqual({ op: "set", values: [] });
	});

	it("replaces the value of a single-value filter", () => {
		const single = { ...status, multi: false };
		expect(r.toggled(single, { op: "equals", values: ["done"] }, "todo")).toEqual({
			op: "equals",
			values: ["todo"],
		});
	});
});

describe("numbers", () => {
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

describe("undo", () => {
	it("says what a change removed", () => {
		const controls: Control[] = [status, date];
		const week = { last: 7, unit: "day", includeCurrent: true } as const;
		const before = { status: { op: "equals" as const, values: ["done"] }, range: week };
		expect(r.changeText(controls, before, { range: week })).toBe("Status filter removed");
		expect(r.changeText(controls, before, {})).toBe("Filters cleared");
		expect(r.changeText(controls, {}, before)).toBeUndefined();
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
