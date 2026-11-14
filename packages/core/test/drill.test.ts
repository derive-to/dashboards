import { describe, expect, it } from "vitest";
import {
	drillMembers,
	drillModel,
	drillOwner,
	keptPath,
	lineSemantics,
	MAX_KEPT_GROUPS,
	rowSelection,
} from "../src/engine/index";
import {
	type DrillState,
	defineModel,
	encodeView,
	itemLink,
	type ResultColumn,
	recordDimensions,
	validateModel,
	viewFor,
	type WireQuery,
} from "../src/index";
import { decodeView } from "../src/schema/index";

const model = defineModel({
	version: 1,
	sources: {
		person: {
			in: "main",
			key: ["id"],
			measures: {},
			dimensions: {
				name: { kind: "string", column: "name", collation: "ci" },
				email: { kind: "string", column: "email", collation: "binary", sensitive: true },
			},
		},
		task: {
			in: "main",
			key: ["id"],
			time: "createdAt",
			drill: { prefer: ["assignee", "priority"] },
			joins: {
				assignee: { to: "person", on: [["assignee_id", "id"]], relationship: "many_to_one" },
			},
			measures: {
				count: { kind: "count", merge: "sum" },
				logged: { kind: "sum", of: "hours", numeric: "float", merge: "sum" },
				avgHours: { kind: "avg", of: "hours", numeric: "float", merge: "none" },
				people: { kind: "count", distinct: "assignee_id", merge: "none" },
				rate: { kind: "ratio", numerator: "count", denominator: "count", merge: "none" },
			},
			dimensions: {
				status: {
					kind: "string",
					column: "status",
					collation: "binary",
					values: ["open", "done"],
					tones: { done: "positive" },
				},
				priority: { kind: "string", column: "priority", collation: "binary" },
				hours: { kind: "number", column: "hours", format: { unit: "h" } },
				assigneeId: { kind: "string", column: "assignee_id", collation: "binary" },
				body: { kind: "string", column: "body", collation: "binary", drill: false },
				secret: { kind: "string", column: "secret", collation: "binary", hidden: true },
				createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
				closedAt: { kind: "time", column: "closed_at", storage: "timestamptz" },
			},
		},
	},
});

describe("which fields a drill offers", () => {
	it("puts the preferred first, then fields with a small set of values; never free text, time, hidden, sensitive or drill: false", () => {
		const readable = () => true;
		expect(drillMembers(model, "task", readable)).toEqual([
			"task.assignee.name",
			"task.priority",
			"task.status",
		]);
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
		expect(drillOwner("task.dd_value_logged")).toBe("task.logged");
		expect(drillOwner("task.dd_bucket_hours")).toBe("task.hours");
		expect(drillOwner("task.dd_rows")).toBeUndefined();
		expect(drillOwner("task.status")).toBe("task.status");
	});

	it("builds no link from a hidden key", () => {
		const links = { task: "/tasks/{id}" };
		expect(itemLink(links, { source: "task", id: "7", key: { id: 7 } })).toBe("/tasks/7");
		expect(itemLink(links, { source: "task", id: "x9Hq", values: {} } as never)).toBeUndefined();
	});
});

const columns: ResultColumn[] = [
	{ id: "t", label: "Day", type: "time", member: "task.createdAt", grain: "day" },
	{ id: "d1", label: "Status", type: "string", member: "task.status" },
	{ id: "d2", label: "Priority", type: "string", member: "task.priority" },
	{ id: "m1", label: "Tasks", type: "int" },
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
		const span = { from: Date.UTC(2026, 10, 1, 12) * 1000, to: Date.UTC(2026, 10, 3) * 1000 };
		expect(steps(rowSelection({ ...drawn, span }, rows[3]))).toEqual([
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
		const many = Array.from({ length: MAX_KEPT_GROUPS + 1 }, (_, i) => [
			"2026-11-01",
			"open",
			`p${i}`,
			1,
		]);
		const other = ["2026-11-01", "open", { mark: "other" }, 1] as const;
		const cuts = { segments: [[1, many.map((r) => r[2] ?? null)] as const] };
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

describe("a drill in a link", () => {
	const drill: DrillState = {
		origin: { kind: "dashboard", dashboardId: "ops", widgetId: "byStatus", picks: {} },
		entry: "m1",
		execution: "sealed-execution",
		path: ["sealed-selection"],
		view: { by: "items" },
	};

	it("round-trips in a dashboard's view, or is left out", () => {
		const picks = { status: { op: "equals" as const, values: ["open"] } };
		expect(decodeView(encodeView({ picks, drill })).view).toEqual({ picks, drill });
		expect(decodeView(encodeView({ picks, drill }, { drill: "omit" })).view).toEqual({ picks });
	});

	it("is dropped and named when its widget is gone or its text is not a drill", () => {
		const doc = { tabs: [], controls: [], widgets: {} };
		expect(viewFor(doc, { picks: {}, drill }).dropped).toEqual(["drill"]);
		expect(decodeView([["dd.drill", '{"path":1}']]).dropped).toEqual(["drill"]);
	});
});

describe("the records hint", () => {
	const withRecords = (records: object) => ({
		...model,
		sources: { ...model.sources, task: { ...model.sources.task, records } },
	});
	const codes = (records: object) =>
		validateModel(withRecords(records) as typeof model).map((i) => i.code);

	it("refuses the removed link, an unknown key, a key that is not expose or hide, and a sensitive title", () => {
		const base = { order: [], columns: ["status"] };
		expect(codes({ ...base, link: "/tasks/{id}" })).toEqual(["MODEL_SHAPE"]);
		expect(codes({ ...base, colour: "red" })).toEqual(["MODEL_SHAPE"]);
		expect(codes({ ...base, key: "hidden" })).toEqual(["HINT_INVALID"]);
		expect(codes({ ...base, title: "secret" })).toEqual(["HINT_INVALID"]);
		expect(codes({ ...base, key: "hide", title: "priority" })).toEqual([]);
	});
});
