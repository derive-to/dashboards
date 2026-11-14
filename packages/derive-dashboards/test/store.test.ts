import { createDashEndpoint, type Doc, emptyDoc } from "@derive-to/dashboards-core";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createTables, deriveDashboards } from "../src/index";
import { tenantHash } from "../src/store/tenant";
import { call, db, doc, fixtureOptions } from "./fixture";
import { pgliteAdapter } from "./pglite-adapter";

const NOW = "2026-11-12T10:00:00.000Z";
const adapter = pgliteAdapter(db);

/** Tenant a has customized the code-defined "tasks" dashboard: its own copy, at version 2. */
beforeAll(async () => {
	await createTables(adapter);
	const hash = await tenantHash({ org: "a" });
	const custom: Doc = { ...doc, meta: { title: "Our tasks" } };
	await adapter.create({
		table: "dd_dashboard",
		data: {
			id: "s1",
			tenant: { org: "a" },
			tenant_hash: hash,
			key: "tasks",
			title: "Our tasks",
			description: null,
			owner_id: "u1",
			owner_kind: "user",
			current_version: 2,
			default_of: "tasks",
			archived_at: null,
			created_at: NOW,
			updated_at: NOW,
		},
	});
	await adapter.create({
		table: "dd_dashboard_version",
		data: {
			id: "s1-v2",
			dashboard_id: "s1",
			tenant_hash: hash,
			n: 2,
			spec: custom,
			spec_version: 1,
			author_id: "u1",
			author_kind: "user",
			request_id: "r2",
			message: null,
			created_at: NOW,
		},
	});
});

const dash = deriveDashboards({
	...fixtureOptions().options,
	database: adapter,
	queryLog: true,
});
const ask = (path: string, viewer: string, body?: unknown) =>
	call(path, viewer, body, { handler: dash.handler });

describe("dashboards from the store", () => {
	it("serves a tenant's customized copy of a code-defined dashboard, and the code one to others", async () => {
		expect(
			(await ask("/dashboards/get", "admin", { dashboardId: "default:tasks" })).body,
		).toMatchObject({
			id: "default:tasks",
			version: 2,
			document: { meta: { title: "Our tasks" } },
		});
		expect(
			(await ask("/dashboards/get", "other", { dashboardId: "default:tasks" })).body,
		).toMatchObject({
			id: "default:tasks",
			version: 0,
		});
		expect((await ask("/dashboards/list", "admin")).body).toEqual({
			dashboards: [{ id: "default:tasks", title: "Our tasks", version: 2 }],
			can: { create: true },
		});
	});

	it("keeps serving the built-in while a customized copy is unpublished", async () => {
		// Tenant b has started a copy of "tasks": a row with no published version yet.
		await adapter.create({
			table: "dd_dashboard",
			data: {
				id: "b1",
				tenant: { org: "b" },
				tenant_hash: await tenantHash({ org: "b" }),
				key: "tasks",
				title: "Draft copy",
				description: null,
				owner_id: "u9",
				owner_kind: "user",
				current_version: null,
				default_of: "tasks",
				archived_at: null,
				created_at: NOW,
				updated_at: NOW,
			},
		});
		expect(
			(await ask("/dashboards/get", "other", { dashboardId: "default:tasks" })).body,
		).toMatchObject({ id: "default:tasks", version: 0 });
		expect((await ask("/dashboards/get", "other", { dashboardId: "b1" })).status).toBe(404);
		expect((await ask("/dashboards/list", "other")).body).toEqual({
			dashboards: [{ id: "default:tasks", title: "Tasks", version: 0 }],
			can: { create: true },
		});
	});

	it("answers a built-in's copy only by its built-in id, so can is asked about what is served", async () => {
		const asks = [
			ask("/dashboards/get", "admin", { dashboardId: "s1" }),
			ask("/dashboards/get", "admin", { dashboardId: "tasks" }),
			ask("/dashboards/tile", "admin", { dashboardId: "s1", widgetId: "byStatus" }),
			ask("/dashboards/tile", "admin", { dashboardId: "tasks", widgetId: "byStatus" }),
			ask("/dashboards/versions", "admin", { dashboardId: "s1" }),
			ask("/dashboards/draft/start", "admin", { dashboardId: "s1" }),
		];
		expect((await Promise.all(asks)).map((r) => r.status)).toEqual([404, 404, 404, 404, 404, 404]);
	});

	it("runs a stored dashboard's tiles at its pinned version, for its own tenant only", async () => {
		const tile = { dashboardId: "default:tasks", widgetId: "byStatus" };
		expect((await ask("/dashboards/tile", "admin", { ...tile, version: 1 })).status).toBe(409);
		expect((await ask("/dashboards/tile", "admin", { ...tile, version: 2 })).status).toBe(200);
		expect((await ask("/dashboards/get", "other", { dashboardId: "s1" })).status).toBe(404);
	});

	it("logs each answered query when the query log is on", async () => {
		await ask("/query/run", "member", {
			query: { kind: "aggregate", source: "task", measures: [{ id: "m1", measure: "task.count" }] },
		});
		const mine = [{ field: "viewer_id", value: "u2" }];
		await expect.poll(() => adapter.count({ table: "dd_query_log", where: mine })).toBe(1);
		const [row] = await adapter.findMany({ table: "dd_query_log", where: mine });
		expect(row).toMatchObject({
			source: "task",
			rows: 1,
			cache: "off",
			tenant_hash: await tenantHash({ org: "a" }),
		});
	});

	it("refuses to start with an invalid code-defined dashboard, naming the problem", () => {
		const broken = { ...emptyDoc("x"), meta: { title: "" } };
		const options = { ...fixtureOptions().options, dashboards: [{ key: "bad", document: broken }] };
		expect(() => deriveDashboards(options)).toThrow(
			'The dashboard "bad" is not a valid document: meta.title',
		);
	});

	it("refuses to start when the model reads a connection that has no source", () => {
		const { options } = fixtureOptions();
		expect(() =>
			deriveDashboards({
				drill: true,
				...options,
				connections: {},
			}),
		).toThrow('The model reads "main", which `connections` does not have.');
	});

	it("answers an unexpected error as 500 INTERNAL, and hands it to onError", async () => {
		const onError = vi.fn<(error: unknown, request: Request) => void>();
		const broken = createDashEndpoint("/broken", {
			method: "GET",
			access: { kind: "signed_in" },
			parse: () => ({}),
			handler: () => {
				throw new Error("a host bug");
			},
		});
		const plugin = { id: "broken", version: "1", endpoints: { broken } };
		const options = { ...fixtureOptions().options, plugins: [plugin], onError };
		const response = await call("/broken", "member", undefined, {
			handler: deriveDashboards(options).handler,
		});
		expect(response.status).toBe(500);
		expect(response.body).toMatchObject({ error: { code: "INTERNAL" } });
		// The message is words to read, never an object turned into "[object Object]".
		expect(JSON.stringify(response.body)).toContain("Something went wrong");
		expect(onError.mock.calls[0]?.[0]).toEqual(new Error("a host bug"));
	});
});
