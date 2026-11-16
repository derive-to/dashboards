import { createDashEndpoint, type DashPlugin } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";

const dashboardId = "default:tasks";
const byStatus = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
	dimensions: [{ id: "d1", member: "task.status" }],
};

/** Any records cursor: opaque text. */
const CURSOR: unknown = expect.any(String);

describe("dashboards by reference", () => {
	it("lists the dashboards a viewer may view", async () => {
		expect((await call("/dashboards/list", "member")).body).toEqual({
			dashboards: [{ id: dashboardId, title: "Tasks", version: 0 }],
			can: { create: false },
		});
	});

	it("refuses tiles against a version the dashboard is not at", async () => {
		const stale = await call("/dashboards/tile", "admin", {
			dashboardId,
			widgetId: "byStatus",
			version: 3,
		});
		expect(stale).toMatchObject({ status: 409, body: { error: { code: "VERSION_CONFLICT" } } });
	});

	it("pages the rows behind a tile under the viewer's policy, newest first", async () => {
		const first = await call("/dashboards/records", "member", {
			dashboardId,
			widgetId: "byStatus",
			limit: 1,
		});
		const columns = [
			{ member: "task.status", label: "Status", type: "string" },
			{ member: "task.createdAt", label: "Created at", type: "time" },
		];
		expect(first.body).toEqual({
			columns,
			rows: [["open", "2026-11-03T10:00:00.000000Z"]],
			next: CURSOR,
		});
		const second = await call("/dashboards/records", "member", {
			dashboardId,
			widgetId: "byStatus",
			limit: 1,
			after: String(first.body["next"]),
		});
		expect(second.body).toEqual({
			columns,
			rows: [["done", "2026-11-02T10:00:00.000000Z"]],
		});
		const forged = await call("/dashboards/records", "member", {
			dashboardId,
			widgetId: "byStatus",
			after: "not-a-cursor",
		});
		expect(forged).toMatchObject({ status: 400, body: { error: { code: "CURSOR_INVALID" } } });
	});

	it("lists a control's values from rows the viewer can read", async () => {
		const values = await call("/dashboards/control-values", "other", {
			dashboardId,
			controlId: "status",
		});
		expect(values.body).toEqual({ values: ["open"], more: false });
		const searched = await call("/dashboards/control-values", "admin", {
			dashboardId,
			controlId: "status",
			search: "do",
		});
		expect(searched.body).toEqual({ values: ["done"], more: false });
	});
});

describe("members and free queries", () => {
	it("lists a member's values, a page at a time", async () => {
		const page = await call("/meta/values", "admin", { member: "task.status", limit: 1 });
		expect(page.body).toEqual({ values: ["done"], more: true });
	});

	it("runs a free query the viewer may read, and refuses one with a member they may not", async () => {
		const ran = await call("/query/run", "admin", { query: byStatus });
		expect(ran.body).toMatchObject({
			rows: [
				["done", { t: "int", v: "2" }],
				["open", { t: "int", v: "1" }],
			],
		});
		const refused = await call("/query/run", "narrow", { query: byStatus });
		expect(refused).toMatchObject({ status: 403, body: { error: { code: "FORBIDDEN" } } });
	});

	it("refuses a sensitive member on every path", async () => {
		const owners = { ...byStatus, dimensions: [{ id: "d1", member: "task.owner" }] };
		expect(await call("/query/run", "admin", { query: owners })).toMatchObject({
			status: 403,
			body: { error: { code: "FORBIDDEN" } },
		});
	});

	it("streams a batch, one line per query, a refused one on its own line", async () => {
		const batch = await call("/query/batch", "member", {
			queries: [byStatus, { ...byStatus, source: "nope" }],
		});
		expect(batch.body.results[0]).toMatchObject({
			rows: [
				["done", { t: "int", v: "1" }],
				["open", { t: "int", v: "1" }],
			],
		});
		expect(batch.body.results[1]).toMatchObject({ error: { code: "QUERY_INVALID" } });
	});

	it("refuses a free query's rows when the viewer may not read a record column", async () => {
		const plain = { ...byStatus, dimensions: [] };
		expect(await call("/query/records", "narrow", { query: plain })).toMatchObject({
			status: 403,
			body: { error: { code: "FORBIDDEN" } },
		});
	});

	it("pages a free query's records and validates references", async () => {
		const records = await call("/query/records", "admin", { query: byStatus, limit: 10 });
		expect(records.body.rows).toHaveLength(3);
		const bad = await call("/query/validate", "admin", {
			query: { ...byStatus, dimensions: [{ id: "d1", member: "task.nope" }] },
		});
		expect(bad.body).toEqual({
			issues: [
				{
					code: "QUERY_INVALID",
					message: '"task.nope" is not a dimension of "task".',
					path: ["dimensions", 0, "member"],
				},
			],
		});
	});
});

describe("the handler's guards", () => {
	it("refuses a POST from an untrusted origin, and allows a trusted one", async () => {
		const tile = { dashboardId, widgetId: "byStatus" };
		const refused = await call("/dashboards/tile", "admin", tile, {
			origin: "https://evil.example",
		});
		expect(refused.status).toBe(403);
		expect(JSON.stringify(refused.body)).toContain(
			'add it to deriveDashboards({ trustedOrigins: [\\"https://evil.example\\"] })',
		);
		expect(
			(await call("/dashboards/tile", "admin", tile, { origin: "https://app.example" })).status,
		).toBe(200);
	});

	it("mounts a plugin's endpoints and runs its hooks around the core's, after ones with the answer", async () => {
		const seen: string[] = [];
		const answers: unknown[] = [];
		const plugin: DashPlugin = {
			id: "audit",
			version: "1.0.0",
			endpoints: {
				ping: createDashEndpoint("/audit/ping", {
					method: "GET",
					access: { kind: "signed_in" },
					parse: () => ({}),
					handler: () => ({ pong: true }),
				}),
			},
			hooks: {
				before: [
					{
						matcher: (path) => path.startsWith("/dashboards"),
						handler: (ctx) => void seen.push(ctx.request.url),
					},
				],
				after: [
					{
						matcher: (path) => path === "/dashboards/list",
						handler: (ctx) => void answers.push(ctx.result),
					},
				],
			},
		};
		const dash = deriveDashboards({
			...fixtureOptions().options,
			plugins: [plugin],
		});
		expect((await call("/audit/ping", "admin", undefined, { handler: dash.handler })).body).toEqual(
			{ pong: true },
		);
		await call("/dashboards/list", "admin", undefined, { handler: dash.handler });
		expect(seen).toEqual(["http://app.test/api/dashboards/dashboards/list"]);
		expect(answers).toHaveLength(1);
		expect(answers[0]).toHaveProperty("dashboards");
	});
});

describe("the result cache", () => {
	it("answers an equal request from the cache until a write invalidates its source", async () => {
		const fixture = fixtureOptions();
		const dash = deriveDashboards({
			...fixture.options,
			cache: { ttl: 60 },
		});
		const ask = () => call("/query/run", "admin", { query: byStatus }, { handler: dash.handler });
		expect((await ask()).body.receipt).toMatchObject({ cache: "miss", answeredBy: "base" });
		const ran = fixture.statements();
		expect((await ask()).body.receipt).toMatchObject({ cache: "hit", answeredBy: "cache" });
		expect(fixture.statements()).toBe(ran);
		await dash.api.cache.invalidate({ tenant: { org: "a" }, sources: ["task"] });
		expect((await ask()).body.receipt).toMatchObject({ cache: "miss" });
	});

	it("serves a stale answer while it refreshes, then the fresh one", async () => {
		const fixture = fixtureOptions();
		const dash = deriveDashboards({
			...fixture.options,
			cache: { ttl: 0, staleTtl: 60 },
		});
		const ask = () => call("/query/run", "admin", { query: byStatus }, { handler: dash.handler });
		expect((await ask()).body.receipt).toMatchObject({ cache: "miss" });
		const before = fixture.statements();
		expect((await ask()).body.receipt).toMatchObject({ cache: "stale", answeredBy: "cache" });
		await expect.poll(() => fixture.statements()).toBeGreaterThan(before);
	});

	it("never shares an answer between viewers whose policies bind differently", async () => {
		const fixture = fixtureOptions();
		const dash = deriveDashboards({
			...fixture.options,
			cache: { ttl: 60 },
		});
		const ask = (viewer: string) =>
			call("/query/run", viewer, { query: byStatus }, { handler: dash.handler });
		await ask("admin");
		const member = await ask("member");
		expect(member.body).toMatchObject({
			rows: [
				["done", { t: "int", v: "1" }],
				["open", { t: "int", v: "1" }],
			],
		});
		expect(member.body.receipt).toMatchObject({ cache: "miss" });
	});
});
