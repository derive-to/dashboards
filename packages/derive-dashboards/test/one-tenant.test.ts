import { defineModel } from "@derive-to/dashboards-core";
import { memorySource } from "@derive-to/dashboards-core/conformance";
import { describe, expect, it } from "vitest";
import { customSource, deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";

/**
 * An app of one tenant: no tenant keys in the model, no tenant or policy on its source, and a
 * viewer with no tenant. It answers and lists dashboards like any other.
 */
const model = defineModel({
	version: 1,
	sources: {
		task: {
			in: "main",
			key: ["id"],
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: { status: { kind: "string", column: "status", collation: "binary" } },
		},
	},
});

const tasks = [
	{ id: "t1", status: "done" },
	{ id: "t2", status: "open" },
	{ id: "t3", status: "open" },
];

const dash = deriveDashboards({
	drill: true,
	model,
	viewer: () => ({ id: "u1" }),
	access: { can: () => true },
	connections: { main: customSource(memorySource({ task: tasks })) },
});

describe("an app of one tenant", () => {
	it("answers a viewer with no tenant from every row, and lists its dashboards", async () => {
		const query = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [{ id: "d1", member: "task.status" }],
			order: [{ by: "d1", dir: "asc" }],
		};
		const answered = await call("/query/run", "u1", { query }, { handler: dash.handler });
		expect(answered.status).toBe(200);
		expect((answered.body as unknown as { rows: unknown }).rows).toEqual([
			["done", { t: "int", v: "1" }],
			["open", { t: "int", v: "2" }],
		]);
		const listed = await call("/dashboards/list", "u1", undefined, { handler: dash.handler });
		expect(listed.status).toBe(200);
	});

	it("names the method a path answers, and joins a body's problems as sentences", async () => {
		const wrong = await call("/dashboards/list", "u1", {}, { handler: dash.handler });
		expect(wrong.status).toBe(404);
		expect(JSON.stringify(wrong.body)).toContain(
			"/api/dashboards/dashboards/list answers GET, not POST.",
		);
		const query = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "r", measure: "task.count" }],
			dimensions: [{ id: "q", member: "task.status" }],
		};
		const bad = await call("/query/run", "u1", { query }, { handler: dash.handler });
		expect(bad).toMatchObject({
			status: 400,
			body: {
				error: {
					code: "QUERY_INVALID",
					message:
						"query.measures.0.id: A measure's id in a query is m and a number: m1, m2. query.dimensions.0.id: A dimension's id in a query is d and a number: d1, d2.",
				},
			},
		});
	});
});

describe("a model with tenant keys", () => {
	it("refuses a viewer with no tenant value on every endpoint, stored dashboards included", async () => {
		const keyed = deriveDashboards({
			...fixtureOptions().options,
			// @ts-expect-error a viewer missing the tenant key does not compile; a JavaScript host is still refused at run time
			viewer: () => ({ id: "u1", roles: ["admin"] }),
		});
		for (const path of ["/dashboards/list", "/meta"]) {
			// oxlint-disable-next-line no-await-in-loop -- one path at a time
			const refused = await call(path, "u1", undefined, { handler: keyed.handler });
			expect(refused.status).toBe(403);
			expect(JSON.stringify(refused.body)).toContain("TENANT_MISSING");
		}
	});

	it("counts an empty tenant value as missing, as core does", async () => {
		const empty = deriveDashboards({
			...fixtureOptions().options,
			viewer: () => ({ id: "u1", roles: ["admin"], tenant: { org: "" } }),
		});
		for (const path of ["/dashboards/list", "/meta"]) {
			// oxlint-disable-next-line no-await-in-loop -- one path at a time
			const refused = await call(path, "u1", undefined, { handler: empty.handler });
			expect(refused.status).toBe(403);
			expect(JSON.stringify(refused.body)).toContain("TENANT_MISSING");
		}
	});
});
