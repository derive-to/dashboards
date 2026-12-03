import { describe, expect, it } from "vitest";
import {
	itemLink,
	type ResultColumn,
	recordDimensions,
	validateModel,
	type WireQuery,
} from "../src/index";
import { drillMembers } from "../src/query/drill/fields";
import {
	drillModel,
	drillOwner,
	keptPath,
	lineSemantics,
	offeredMembers,
	rowSelection,
} from "../src/query/drill/internal";
import { MAX_KEPT_GROUPS } from "../src/query/drill/types";

import { model } from "./drill-model";

/** The bucket fields a drill makes for `task.hours` declared as given. */
function bucketFields(hours: object): string[] {
	const task = model.sources.task;
	const dimensions = { ...task.dimensions, hours };
	const sources = { ...model.sources, task: { ...task, dimensions } };
	const made = drillModel({ ...model, sources } as typeof model).sources.task?.dimensions ?? {};
	return Object.keys(made).filter((n) => n.startsWith("dd_bucket_"));
}

/** The model with one more measure on its tasks: the test's own copy, so the model every test reads stays as it is. */
function withTaskMeasure(to: typeof model, measures: Record<string, unknown>): typeof model {
	const copy = structuredClone(to);
	Object.assign(copy.sources.task.measures, measures);
	return copy;
}

describe("which fields a drill offers", () => {
	it("puts the preferred first, then fields with a small set of values; never free text, time, hidden, sensitive or drill: false", () => {
		const readable = () => true;
		expect(drillMembers(model, "task", readable)).toEqual([
			"task.assignee.name",
			"task.priority",
			"task.status",
		]);
	});

	it("never breaks down by the buckets of a number the model keeps out of drills", () => {
		expect(bucketFields({ kind: "number", column: "hours", buckets: [2, 8] })).toEqual([
			"dd_bucket_hours",
		]);
		expect(
			bucketFields({ kind: "number", column: "hours", buckets: [2, 8], drill: false }),
		).toEqual([]);
	});

	it("offers the tile's own field at its total, and not once the path fixes it", () => {
		const query = {
			kind: "aggregate" as const,
			source: "task",
			measures: [{ id: "m1" as const, measure: "task.count" }],
			dimensions: [{ id: "d1" as const, member: "task.status" }],
		};
		const readable = () => true;
		for (const op of ["in", "equals"] as const) {
			const filtered = { ...query, filters: { member: "task.status", op, values: ["done"] } };
			expect(offeredMembers(model, filtered, { fixed: [], other: [] }, readable)).not.toContain(
				"task.status",
			);
		}
		expect(offeredMembers(model, query, { fixed: [], other: [] }, readable)).toContain(
			"task.status",
		);
		expect(
			offeredMembers(model, query, { fixed: ["task.status"], other: [] }, readable),
		).not.toContain("task.status");
	});

	it("marks a ratio's numerator rows even when the numerator has no condition of its own", () => {
		// task.rate is count / count: every row is the numerator's, so every row is flagged.
		const flag = drillModel(model).sources.task?.dimensions.dd_flag_rate;
		expect(flag).toMatchObject({ kind: "expr", type: "boolean", hidden: true });
	});

	it("refuses a hint that does not resolve", () => {
		const task = model.sources.task;
		const bad = {
			...model,
			sources: {
				...model.sources,
				task: {
					...task,
					drill: { prefer: ["nope"] },
					records: { order: [], columns: [], title: "x" },
				},
			},
		};
		expect(validateModel(bad).map((i) => i.code)).toEqual(["DRILL_PREFER_UNKNOWN", "HINT_INVALID"]);
	});
});

describe("a drill's line and its items", () => {
	const set: WireQuery = {
		kind: "aggregate",
		source: "task",
		measures: ["count", "logged", "avgHours", "people", "rate"].map((m, i) => ({
			id: `m${i + 1}` as const,
			measure: `task.${m}`,
		})),
		calc: [{ id: "c1", formula: { op: "+", args: [{ ref: "m1" }, { ref: "m2" }] } }],
	};
	const of = (measure: string) => lineSemantics(drillModel(model), set, { steps: [], measure });

	it("lists rows, rows with a value, distinct values, a ratio's rows, and no rows for a formula", () => {
		expect(of("m1")).toEqual({
			semantics: "rows",
			items: { ok: true },
			additive: true,
			counted: true,
		});
		expect(of("m2")).toMatchObject({ semantics: "rows", value: "task.hours" });
		expect(of("m3")).toMatchObject({ semantics: "non-null", value: "task.hours", ranked: true });
		expect(of("m4")).toMatchObject({ semantics: "distinct", value: "task.assigneeId" });
		expect(of("m5")).toMatchObject({ semantics: "ratio" });
		expect(of("c1")).toMatchObject({
			semantics: "expression",
			items: { ok: false, code: "FORMULA_ITEMS" },
		});
	});

	it("says a count with a condition of its own counts some of its source's rows", () => {
		// "Done" counts the tasks that are done: the source's noun, "tasks", names all of them.
		const done = {
			kind: "count",
			merge: "sum",
			where: { member: "task.status", op: "in", values: ["done"] },
		};
		const withDone = withTaskMeasure(model, { done });
		const query = { ...set, measures: [{ id: "m1" as const, measure: "task.done" }], calc: [] };
		const line = lineSemantics(drillModel(withDone), query, { steps: [], measure: "m1" });
		expect(line).toMatchObject({ semantics: "rows", counted: true, conditional: true });
		// A count of every row has no such condition, and says nothing of one.
		expect(of("m1")).not.toHaveProperty("conditional");
	});

	it("shows up to twelve safe fields by default: text first, then the time field, then numbers", () => {
		expect(recordDimensions(model, "task")).toEqual([
			"status",
			"priority",
			"assigneeId",
			"createdAt",
			"hours",
		]);
	});

	it("checks a drill's own field as the host's member it stands for", () => {
		expect(drillOwner(model, "task.dd_value_logged")).toBe("task.logged");
		expect(drillOwner(model, "task.dd_bucket_hours")).toBe("task.hours");
		expect(drillOwner(model, "task.dd_rows")).toBeUndefined();
		expect(drillOwner(model, "task.status")).toBe("task.status");
	});

	it("builds no link from a hidden key", () => {
		const links = { task: "/tasks/{id}" };
		expect(itemLink(links, { source: "task", id: "7", key: { id: 7 } })).toBe("/tasks/7");
		expect(itemLink(links, { source: "task", id: "x9Hq", values: {} } as never)).toBeUndefined();
	});
});

const columns: ResultColumn[] = [
	{ id: "t", role: "time", label: "Day", type: "time", member: "task.createdAt", grain: "day" },
	{ id: "d1", role: "dimension", label: "Status", type: "string", member: "task.status" },
	{ id: "d2", role: "dimension", label: "Priority", type: "string", member: "task.priority" },
	{ id: "m1", role: "measure", label: "Tasks", type: "int" },
];
const calendar = { timezone: "America/New_York", weekStart: 1 as const, fiscalYearStartMonth: 1 };

describe("what a click on a row selects", () => {
	const rows = [
		["2026-11-01", "open", "high", 2],
		["2026-11-01", "open", null, 1],
		["2026-11-01", "open", { mark: "other" }, 4],
		["2026-11-01", { mark: "all" }, { mark: "all" }, 7],
	] as const;
	const drawn = { columns, rows, calendar };

	const steps = (picked: ReturnType<typeof rowSelection>) =>
		"selection" in picked ? picked.selection.steps : picked.refused;

	it("an answer an earlier release sealed, whose columns have no role: read by their ids, the same", () => {
		const sealedBefore = { ...drawn, columns: columns.map(({ role: _role, ...column }) => column) };
		for (const row of rows)
			expect(rowSelection(sealedBefore, row)).toEqual(rowSelection(drawn, row));
	});

	it("a cell: its day's exact window in the zone (a 25-hour day here), both values, null kept", () => {
		expect(rowSelection(drawn, rows[1])).toEqual({
			selection: {
				steps: [
					{
						bucket: {
							member: "task.createdAt",
							from: "2026-11-01T04:00:00.000000Z",
							to: "2026-11-02T05:00:00.000000Z",
							grain: "day",
						},
					},
					{
						group: [
							{ member: "task.status", value: "open" },
							{ member: "task.priority", value: null },
						],
					},
				],
				clicked: { m1: 1 },
			},
		});
	});

	it("a window cut to the tile's range, a total, and Other with the exact groups kept", () => {
		const range = { from: "2026-11-01T12:00:00Z", to: "2026-11-03T00:00:00Z" };
		expect(steps(rowSelection({ ...drawn, range }, rows[3]))).toEqual([
			{
				bucket: {
					member: "task.createdAt",
					from: "2026-11-01T12:00:00.000000Z",
					to: "2026-11-02T05:00:00.000000Z",
					grain: "day",
				},
			},
		]);
		// A dimension's own limit: its kept set is the engine's, whether or not a row shows it.
		const cuts = { segments: [[1, ["high", null, "low"]] as const] };
		expect(steps(rowSelection({ ...drawn, cuts }, rows[2])).at(-1)).toEqual({
			other: { members: ["task.priority"], kept: [["high"], [null], ["low"]] },
		});
		// Without the engine's kept set, Other does not open: it is never guessed from the rows.
		expect(rowSelection(drawn, rows[2])).toEqual({ refused: "OTHER_CUT" });
	});

	it("keeps a search with Other, and refuses Other of a truncated answer", () => {
		const cuts = { segments: [[1, ["high"]] as const] };
		const search = { member: "task.priority", text: "hi" };
		expect(steps(rowSelection({ ...drawn, cuts, search }, rows[2]))).toContainEqual({ search });
		expect(rowSelection({ ...drawn, cuts, truncated: true }, rows[2])).toEqual({
			refused: "OTHER_CUT",
		});
	});

	it("does not drill Other past its cap", () => {
		const names = Array.from({ length: MAX_KEPT_GROUPS + 1 }, (_, i) => `p${String(i)}`);
		const many = names.map((name) => ["2026-11-01", "open", name, 1]);
		const other = ["2026-11-01", "open", { mark: "other" }, 1] as const;
		const cuts = { segments: [[1, names] as const] };
		expect(rowSelection({ ...drawn, cuts, rows: [...many, other] }, other)).toEqual({
			refused: "OTHER_TOO_LARGE",
		});
		const long = [[1, Array.from({ length: 40 }, (_, i) => `${"x".repeat(150)}${i}`)] as const];
		expect(rowSelection({ ...drawn, cuts: { segments: long } }, other)).toEqual({
			refused: "OTHER_TOO_LARGE",
		});
	});

	it("a click on a field the path fixes replaces that step; under Other it narrows", () => {
		const status = { steps: [{ group: [{ member: "task.status", value: "open" }] }] };
		const priority = { steps: [{ group: [{ member: "task.priority", value: "high" }] }] };
		const done = { steps: [{ group: [{ member: "task.status", value: "done" }] }] };
		const other = { steps: [{ other: { members: ["task.status"], kept: [["open"]] } }] };
		expect(keptPath([status, priority, done])).toEqual([2]);
		expect(keptPath([status, priority])).toEqual([0, 1]);
		expect(keptPath([other, done])).toEqual([0, 1]);
	});
});
