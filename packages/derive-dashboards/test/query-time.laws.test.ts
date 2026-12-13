import { defineModel, type WireQuery } from "@derive-to/dashboards-core";
import { beforeAll, expect, it } from "vitest";
import { createTables, deriveDashboards } from "../src/index";
import { db, fixtureOptions } from "./fixture";
import { pgliteAdapter } from "./pglite-adapter";

const database = pgliteAdapter(db);
beforeAll(() => createTables(database));

const { options, statements } = fixtureOptions();
const { task } = options.model.sources;
const viewer = { id: "u1", tenant: { org: "a" }, roles: ["admin"] };
const range = { from: "2026-11-01", to: "2026-11-02" };
const link = (to: string) => ({ to, on: [["id", "id"]], relationship: "one_to_one" }) as const;
const model = defineModel({
	...options.model,
	sources: {
		task: {
			...task,
			dimensions: {
				...task.dimensions,
				createdAt: { kind: "time", column: "created_on", storage: "date" },
				started: task.dimensions.createdAt,
			},
			joins: { project: link("project") },
			paths: { region: { to: "area", via: ["project", "area"] } },
		},
		project: { ...task, joins: { area: link("area") } },
		area: task,
	},
});
const { api } = deriveDashboards({ ...options, model, database });

const count = (time: NonNullable<WireQuery["time"]>) =>
	({
		kind: "aggregate",
		source: "task",
		measures: [{ id: "m1", measure: "task.count" }],
		time,
	}) as const;

const add = (dashboardId: string, main: ReturnType<typeof count>) =>
	({
		viewer,
		body: {
			dashboardId,
			expectedRevision: 0,
			commands: [
				{
					commandId: "add",
					type: "widget.add",
					tab: "main",
					id: "tasks",
					at: { x: 0, y: 0, w: 4, h: 3 },
					widget: { kind: "number", title: "Tasks", queries: { main } },
				},
			],
		},
	}) as const;

it.each([
	[{ dimension: "task.project.createdAt", range }, "TIME_UNKNOWN"],
	[{ dimension: "task.region.createdAt", range }, "TIME_UNKNOWN"],
	[{ dimension: "task.createdAt", grain: "hour", range }, "GRAIN_INVALID"],
	[
		{ dimension: "task.started", grain: "day", range: { from: "2026-03-01", to: "2026-03-01" } },
		"RANGE_INVALID",
	],
	[
		{
			dimension: "task.started",
			range: { from: "2026-03-01T10:00:00Z", to: "2026-03-01T11:00:00+02:00" },
		},
		"RANGE_INVALID",
	],
] as const)(
	"refuses %j identically on a question and a draft before any source read",
	async (time, code) => {
		const query = count(time);
		const draft = await api.newDashboard({ viewer, body: { title: "Tasks" } });
		const before = statements();
		const refusal = { status: 400, code };
		await expect(api.queryRun({ viewer, body: { query } })).rejects.toMatchObject(refusal);
		await expect(api.applyDraft(add(draft.dashboardId, query))).rejects.toMatchObject(refusal);
		const preview = await api.previewDraft({ viewer, body: { dashboardId: draft.dashboardId } });
		expect(preview).toMatchObject({ revision: 0, doc: draft.doc });
		expect(statements()).toBe(before);
	},
);

it("checks a draft's changed queries against the current model before publishing", async () => {
	const original = deriveDashboards({ ...options, database }).api;
	const { dashboardId } = await original.newDashboard({ viewer, body: { title: "Tasks" } });
	const hourly = count({ dimension: "task.createdAt", range, grain: "hour" });
	await original.applyDraft(add(dashboardId, hourly));
	const body = { dashboardId, expectedRevision: 1, head: 0, requestId: "publish" };
	await expect(api.publishDraft({ viewer, body })).rejects.toMatchObject({
		status: 400,
		code: "GRAIN_INVALID",
	});
	expect(await original.publishDraft({ viewer, body })).toEqual({ dashboardId, version: 1 });
});

it.each(["hour", "day"] as const)(
	"returns an empty current %s on its first instant",
	async (grain) => {
		const now = () => new Date("2026-11-02T00:00:00Z");
		const current = deriveDashboards({ ...options, now }).api;
		const query = count({
			dimension: "task.createdAt",
			grain,
			range: { last: 1, unit: grain, includeCurrent: true },
		});
		const result = await current.queryRun({ viewer, body: { query } });
		expect(result.rows).toEqual([]);
	},
);

const firstMinute = (["previous_year", "previous_period"] as const).flatMap((compare) =>
	(["day", "hour"] as const).flatMap((unit) =>
		["00:00:00.000", "00:00:59.999", "00:01:00.000"].map((time) => ({ compare, unit, time })),
	),
);

it.each(firstMinute)(
	"keeps both halves of the current $unit with $compare at $time",
	async ({ compare, unit, time }) => {
		const now = () => new Date(`2026-03-10T${time}Z`);
		const current = deriveDashboards({ ...options, now }).api;
		const when = {
			dimension: "task.createdAt",
			range: { last: 1, unit, includeCurrent: true },
			compare,
		};
		const total = await current.queryRun({ viewer, body: { query: count(when) } });
		const zero = [[{ t: "int", v: "0" }]];
		expect(total.rows).toEqual(zero);
		expect(total.compare?.rows).toEqual(zero);
		const query = count({ ...when, grain: unit, whole: true });
		const series = await current.queryRun({ viewer, body: { query } });
		expect(series.rows).toEqual([]);
		expect(series.compare?.rows).toEqual([]);
		expect(series.whole?.rows).toEqual(zero);
		expect(series.compare?.whole?.rows).toEqual(zero);
	},
);

it.each(firstMinute)(
	"opens the previous $unit at $time with $compare",
	async ({ compare, unit, time }) => {
		const now = () => new Date(`2026-03-10T${time}Z`);
		const current = deriveDashboards({ ...options, now }).api;
		const when = {
			dimension: "task.createdAt",
			range: { last: 1, unit, includeCurrent: true },
			compare,
		};
		for (const series of [false, true]) {
			const query: WireQuery = series
				? { ...count({ ...when, grain: "month", whole: true }), fill: "zero" }
				: count(when);
			const result = await current.queryRun({ viewer, body: { query } });
			if (series && !time.startsWith("00:01")) {
				expect(result.rows).toEqual([]);
				expect(result.compare?.rows).toEqual([]);
			}
			const drill = "drill" in result ? result.drill : undefined;
			const prior = series ? drill?.previousWhole?.answer : drill?.previous?.answer;
			if (!drill || !prior) throw new Error("Missing drill");
			const state = {
				origin: { kind: "query", query },
				execution: drill.execution,
				path: [`${prior}#p0`],
				view: { by: "items" },
			} as const;
			const opened = await current.queryDrill({ viewer, body: { state } });
			expect(opened.view).toMatchObject({ items: [] });
		}
	},
);

it("does not round an empty current hour into a whole day", async () => {
	const now = () => new Date("2026-03-10T12:00:25Z");
	const current = deriveDashboards({ ...options, now }).api;
	const query = {
		...count({
			dimension: "task.createdAt",
			range: { last: 1, unit: "hour", includeCurrent: true },
			grain: "day",
			compare: "previous_period",
		}),
		fill: "zero",
	} as const;
	const result = await current.queryRun({ viewer, body: { query } });
	expect(result.rows).toEqual([]);
	expect(result.compare?.rows).toEqual([]);
});

it.each([
	{ day: "01", byStatus: false, change: "1" },
	{ day: "01", byStatus: true, change: null },
	{ day: "02", byStatus: true, change: "0" },
	{ day: "03", byStatus: true, change: null },
	{ day: "04", byStatus: false, change: "-1" },
	{ day: "09", byStatus: false, change: "0" },
])(
	"agrees with its explanation on Nov $day, grouped=$byStatus",
	async ({ day, byStatus, change }) => {
		const query: WireQuery = {
			...count({
				dimension: "task.createdAt",
				range: {
					from: `2026-11-${day}`,
					to: `2026-11-${String(Number(day) + 1).padStart(2, "0")}`,
				},
				compare: "previous_period",
			}),
			...(byStatus ? { dimensions: [{ id: "d1", member: "task.status" }] } : {}),
			calc: [
				{ id: "c1", formula: { op: "-", args: [{ ref: "m1" }, { ref: "m1", of: "previous" }] } },
			],
		};
		const reader = deriveDashboards(options).api;
		const result = await reader.queryRun({ viewer, body: { query } });
		if (!("drill" in result)) throw new Error("Missing drill");
		const state = {
			origin: { kind: "query", query },
			entry: "c1",
			execution: result.drill.execution,
			path: [`${result.drill.answer}#0`],
			view: { by: "explanation" },
		} as const;
		const opened = await reader.queryDrill({ viewer, body: { state } });
		const expected = change === null ? null : { t: "int", v: change };
		expect(result.rows[0]?.at(-1)).toEqual(expected);
		expect(opened.summary?.value).toEqual(expected);
	},
);

it("compares the same remainder and the full population separately", async () => {
	const current = deriveDashboards(options).api;
	const query: WireQuery = {
		...count({
			dimension: "task.createdAt",
			range: { from: "2026-11-02", to: "2026-11-04" },
			compare: "previous_period",
		}),
		dimensions: [{ id: "d1", member: "task.status", limit: 1, other: true }],
		total: true,
		calc: [
			{ id: "c1", formula: { op: "-", args: [{ ref: "m1" }, { ref: "m1", of: "previous" }] } },
		],
	};
	const result = await current.queryRun({ viewer, body: { query } });
	expect(result.rows).toEqual([
		["done", { t: "int", v: "1" }, { t: "int", v: "0" }],
		[{ mark: "other" }, { t: "int", v: "1" }, { t: "int", v: "1" }],
		[{ mark: "all" }, { t: "int", v: "2" }, { t: "int", v: "1" }],
	]);
});

it("checks time choices in validation without reading customer rows", async () => {
	const before = statements();
	const query = count({ dimension: "task.createdAt", range, grain: "hour" });
	const result = await api.queryValidate({ viewer, body: { query } });
	expect(result.issues).toMatchObject([
		{ code: "QUERY_INVALID", path: ["time"], message: "A date has no hours; use day or longer." },
	]);
	expect(statements()).toBe(before);
});

it("checks mixed dates and timestamps in the published calendar", async () => {
	const local = deriveDashboards({
		...options,
		database,
		time: { timezone: "America/New_York" },
	}).api;
	const selected = count({
		dimension: "task.createdAt",
		grain: "day",
		range: { from: "2026-11-01T02:00:00Z", to: "2026-11-01" },
	});
	const { dashboardId } = await local.newDashboard({ viewer, body: { title: "Tasks" } });
	await local.applyDraft(add(dashboardId, selected));
	const body = { dashboardId, expectedRevision: 1, head: 0, requestId: "november" };
	const utc = deriveDashboards({ ...options, database }).api;
	await expect(utc.publishDraft({ viewer, body })).rejects.toMatchObject({
		status: 400,
		code: "RANGE_INVALID",
	});
	expect(await local.publishDraft({ viewer, body })).toEqual({ dashboardId, version: 1 });
});
