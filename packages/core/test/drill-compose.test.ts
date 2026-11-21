import { expect, it } from "vitest";
import type { WireQuery } from "../src/index";
import { composeDrill } from "../src/query/drill/internal";
import { model } from "./drill-model";

it("compares all measures over the selected rows and refuses an unknown named measure", () => {
	const query: WireQuery = {
		kind: "aggregate",
		source: "task",
		measures: [
			{
				id: "m1",
				measure: "task.count",
				filter: { member: "task.status", op: "equals", values: ["done"] },
			},
			{ id: "m2", measure: "task.count" },
		],
		dimensions: [{ id: "d1", member: "task.priority" }],
		filters: { member: "task.hours", op: "gt", values: [0] },
	};
	const drill = { steps: [{ group: [{ member: "task.priority", value: "high" }] }] };
	const clock = {
		now: new Date(0),
		calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
		quantumSeconds: 60,
	} as const;
	const input = { model, query, drill, clock, readable: () => true };
	expect(composeDrill({ ...input, comparison: true })).toEqual({
		kind: query.kind,
		source: query.source,
		measures: query.measures,
		filters: {
			all: [query.filters, { all: [{ member: "task.priority", op: "equals", values: ["high"] }] }],
		},
	});
	expect(() => composeDrill(input)).toThrow(/name the one clicked/u);
	expect(() =>
		composeDrill({ ...input, comparison: true, drill: { ...drill, measure: "missing" } }),
	).toThrow(/no line "missing"/u);
});
