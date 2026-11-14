import { describe, expect, it } from "vitest";
import {
	type DrillTarget,
	defineModel,
	drillMembers,
	encodeDrill,
	encodeView,
	extendPath,
	nextBucket,
	type ResultColumn,
	recordDimensions,
	rowSteps,
	validateModel,
	viewFor,
} from "../src/index";
import { decodeDrill, decodeView } from "../src/schema/index";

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
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				status: { kind: "string", column: "status", collation: "binary" },
				priority: { kind: "string", column: "priority", collation: "binary" },
				hours: { kind: "number", column: "hours" },
				body: { kind: "string", column: "body", collation: "binary", drill: false },
				secret: { kind: "string", column: "secret", collation: "binary", hidden: true },
				createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
				closedAt: { kind: "time", column: "closed_at", storage: "timestamptz" },
			},
		},
	},
});

describe("which fields a drill offers", () => {
	it("puts the preferred first, a join by each of its fields, and never time, hidden or drill: false", () => {
		const readable = (_id: string, def: { sensitive?: boolean }) => def.sensitive !== true;
		expect(drillMembers(model, "task", readable)).toEqual([
			"task.assignee.name",
			"task.priority",
			"task.status",
			"task.hours",
		]);
	});

	it("refuses a preferred field the source does not have", () => {
		const bad = {
			...model,
			sources: { ...model.sources, task: { ...model.sources.task, drill: { prefer: ["nope"] } } },
		};
		expect(validateModel(bad).map((i) => i.code)).toContain("DRILL_PREFER_UNKNOWN");
	});
});

describe("a records view with no columns of its own", () => {
	it("shows up to four fields: text first, then the time field, then numbers", () => {
		expect(recordDimensions(model, "task")).toEqual(["status", "priority", "createdAt", "hours"]);
	});
});

const columns: ResultColumn[] = [
	{ id: "t", label: "Day", type: "time", member: "task.createdAt", grain: "day" },
	{ id: "d1", label: "Status", type: "string", member: "task.status" },
	{ id: "d2", label: "Priority", type: "string", member: "task.priority" },
	{ id: "m1", label: "Tasks", type: "int" },
];

describe("the steps a row drills into", () => {
	const rows = [
		["2026-11-03", "open", "high", 2],
		["2026-11-03", "open", null, 1],
		["2026-11-03", "open", { mark: "other" }, 4],
		["2026-11-03", { mark: "all" }, { mark: "all" }, 7],
		["2026-11-03", "open", { mark: "all" }, 7],
	] as const;
	const answer = { columns, rows };

	it("a cell: its day and both its values, null as not set", () => {
		expect(rowSteps(answer, rows[1])).toEqual([
			{ bucket: { member: "task.createdAt", from: "2026-11-03", to: "2026-11-04" } },
			{
				group: [
					{ member: "task.status", value: "open" },
					{ member: "task.priority", value: null },
				],
			},
		]);
	});

	it("a segment's Other: the values its limit kept, read from the answer", () => {
		expect(rowSteps(answer, rows[2])?.at(-1)).toEqual({
			other: { members: ["task.priority"], kept: [["high"], [null]] },
		});
	});

	it("a row total drills the row, the grand total the tile's day", () => {
		expect(rowSteps(answer, rows[4])?.slice(1)).toEqual([
			{ group: [{ member: "task.status", value: "open" }] },
		]);
		expect(rowSteps(answer, rows[3])).toHaveLength(1);
	});

	it("the next bucket of each grain, across months, leap days and the hour", () => {
		expect(nextBucket("2028-02-28", "day")).toBe("2028-02-29");
		expect(nextBucket("2026-12-28", "week")).toBe("2027-01-04");
		expect(nextBucket("2026-11-01", "quarter")).toBe("2027-02-01");
		expect(nextBucket("2026-12-31T23:00:00.000000Z", "hour")).toBe("2027-01-01T00:00:00Z");
		expect(nextBucket("not a date", "day")).toBeUndefined();
	});

	it("a click on a field already in the path replaces that step and drops the ones after it", () => {
		const status = { group: [{ member: "task.status", value: "open" }] };
		const priority = { group: [{ member: "task.priority", value: "high" }] };
		const done = { group: [{ member: "task.status", value: "done" }] };
		expect(extendPath([status, priority], [done])).toEqual([done]);
		expect(extendPath([status], [priority])).toEqual([status, priority]);
	});
});

describe("a drill in a link", () => {
	const target: DrillTarget = {
		dashboardId: "ops",
		widgetId: "byStatus",
		picks: { status: { op: "equals", values: ["open"] } },
		steps: [{ group: [{ member: "task.status", value: "open" }] }],
		measure: "m1",
		view: { by: "items", table: true },
		version: 3,
	};

	it("round-trips alone, and inside a dashboard's view", () => {
		expect(decodeDrill(encodeDrill(target))).toEqual({ drill: target, dropped: [] });
		const { dashboardId: _d, picks, version: _v, ...drill } = target;
		expect(decodeView(encodeView({ picks, drill })).view).toEqual({ picks, drill });
	});

	it("is dropped and named when its widget is gone or its text is not a drill", () => {
		const { dashboardId: _d, picks: _p, version: _v, ...drill } = target;
		const doc = { tabs: [], controls: [], widgets: {} };
		expect(viewFor(doc, { picks: {}, drill }).dropped).toEqual(["byStatus"]);
		expect(decodeView([["dd.drill", '{"steps":1}']]).dropped).toEqual(["drill"]);
	});
});
