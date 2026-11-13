import { defineModel } from "@derive-dashboards/core";
import { memorySource } from "@derive-dashboards/core/conformance";
import { describe, expect, it } from "vitest";
import { customSource, deriveDashboards } from "../src/index";
import { call } from "./fixture";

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
});
