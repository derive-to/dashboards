import { describe, expect, it } from "vitest";
import { call, rowsOf, tiles, VIEWERS } from "./fixture";

describe("the handler", () => {
	it("refuses a request with no viewer", async () => {
		expect((await call("/meta", null)).status).toBe(401);
		expect((await call("/dashboards/tiles", null, tiles())).status).toBe(401);
	});

	it("refuses a viewer `can` says no to", async () => {
		VIEWERS["blocked"] = { id: "blocked", tenant: { org: "a" }, roles: ["admin"] };
		expect(
			await call("/dashboards/get", "blocked", { dashboardId: "default:tasks" }),
		).toMatchObject({ status: 403, body: { error: { code: "FORBIDDEN" } } });
	});

	it("answers a tile under the viewer's tenant and policy", async () => {
		expect(rowsOf(await call("/dashboards/tiles", "admin", tiles()))).toEqual([
			["done", { t: "int", v: "2" }],
			["open", { t: "int", v: "1" }],
		]);
		expect(rowsOf(await call("/dashboards/tiles", "member", tiles()))).toEqual([
			["done", { t: "int", v: "1" }],
			["open", { t: "int", v: "1" }],
		]);
		expect(rowsOf(await call("/dashboards/tiles", "other", tiles()))).toEqual([
			["open", { t: "int", v: "1" }],
		]);
	});

	it("applies a viewer's pick and reports a bad one on its tile", async () => {
		const picked = await call(
			"/dashboards/tiles",
			"admin",
			tiles({ status: { op: "equals", values: ["open"] } }),
		);
		expect(rowsOf(picked)).toEqual([["open", { t: "int", v: "1" }]]);
		const bad = await call(
			"/dashboards/tiles",
			"admin",
			tiles({ status: { op: "in", values: ["open"] } }),
		);
		expect(bad.body.results[0]).toMatchObject({ error: { code: "PICK_INVALID" } });
	});

	it("labels columns from the model", async () => {
		const result = await call("/dashboards/tiles", "admin", tiles());
		expect(result.body.results[0]?.columns).toEqual([
			{ id: "d1", role: "dimension", label: "Status", type: "string", member: "task.status" },
			{ id: "m1", role: "measure", label: "Tasks", type: "int", additive: true },
		]);
	});

	it("returns 400 for a body it does not accept and 404 for an unknown dashboard", async () => {
		expect(
			(await call("/dashboards/tiles", "admin", { dashboardId: "default:tasks", tiles: [] }))
				.status,
		).toBe(400);
		expect((await call("/dashboards/get", "admin", { dashboardId: "default:nope" })).status).toBe(
			404,
		);
		expect((await call("/nowhere", "admin")).status).toBe(404);
	});

	it("lists the members a viewer may use, with labels, types and value lists", async () => {
		expect((await call("/meta", "member")).body).toEqual({
			sources: [
				{
					name: "task",
					label: "Task",
					measures: [{ id: "task.count", label: "Tasks", type: "int", aggregate: "count" }],
					dimensions: [
						{ id: "task.status", label: "Status", type: "string", values: "lookup" },
						{ id: "task.createdAt", label: "Created at", type: "time" },
					],
					joins: [],
				},
			],
		});
		const narrow = (await call("/meta", "narrow")).body.sources as {
			dimensions: { id: string }[];
		}[];
		expect(narrow[0]?.dimensions.map((d) => d.id)).toEqual(["task.createdAt"]);
	});
});
