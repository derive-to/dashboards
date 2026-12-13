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
