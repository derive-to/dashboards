import {
	CONTEXT_HEADER,
	type ContextOrigin,
	defineModel,
	encodeContext,
	type StandardSchemaV1,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { deriveDashboards, queryProvider, refuseContext } from "../src/index";
import { dashboardTools } from "../src/mcp/index";

// A host's context end to end on the server: read once per call, checked by the host's schema,
// resolved after sign-in against what the call reads for, and given to the host's code.

const model = defineModel({
	version: 1,
	sources: {
		items: {
			in: "qp",
			key: ["id"],
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: { region: { kind: "string", column: "region", collation: "binary" } },
		},
	},
});

type Picks = { region?: string; viewAs?: string };

/** A schema as any Standard Schema library gives one: picks with an optional string region. */
const picksSchema: StandardSchemaV1<unknown, Picks> = {
	"~standard": {
		version: 1,
		vendor: "test",
		validate: (value) => {
			const v = value ?? {};
			if (typeof v !== "object" || Array.isArray(v)) return { issues: [{ message: "object" }] };
			const region: unknown = Reflect.get(v, "region");
			if (region !== undefined && typeof region !== "string")
				return { issues: [{ message: "a string", path: ["region"] }] };
			return { value: v };
		},
	},
};

/** A resolve that refuses any "view as". */
const forbidViewAs = (picks: Picks) =>
	picks.viewAs === undefined ? picks : refuseContext("forbidden", "You cannot view as them.");

/** The viewer a test request names. */
const viewerOf = (request: Request) => ({ id: request.headers.get("x-viewer") ?? "" });

const query: WireQuery = {
	kind: "aggregate",
	source: "items",
	measures: [{ id: "m1", measure: "items.count" }],
};

function serving(resolve?: (picks: Picks, at: { origin: ContextOrigin }) => unknown) {
	const seen = { answered: [] as unknown[], required: [] as unknown[], origins: [] as unknown[] };
	const dash = deriveDashboards({
		model,
		connections: {
			qp: queryProvider({
				answer: (_read, at) => {
					seen.answered.push(at.context);
					return Promise.resolve({ rows: [[1]] });
				},
			}),
		},
		context: {
			schema: picksSchema,
			...(resolve === undefined
				? {}
				: {
						resolve: (picks: Picks, at: { origin: ContextOrigin }) => {
							seen.origins.push(at.origin);
							return resolve(picks, at);
						},
					}),
		},
		compose: {
			required: ({ context }) => {
				seen.required.push(context);
				return [];
			},
		},
		secret: "s".repeat(32),
		viewer: (request) =>
			request.headers.get("x-viewer") === null
				? null
				: { id: request.headers.get("x-viewer") ?? "" },
		access: { can: () => true },
	});
	return { dash, seen };
}

const as = (viewer: string | null, context?: unknown) =>
	new Headers({
		...(viewer === null ? {} : { "x-viewer": viewer }),
		...(context === undefined ? {} : { [CONTEXT_HEADER]: encodeContext(context) }),
	});

describe("a host's context", () => {
	it("reaches the host's provider and required filters, resolved once per call", async () => {
		const { dash, seen } = serving((picks) => ({ ...picks, resolved: true }));
		await dash.api.queryRun({ body: { query }, headers: as("u1", { region: "eu" }) });
		expect(seen.answered).toEqual([{ region: "eu", resolved: true }]);
		expect(seen.required).toEqual([{ region: "eu", resolved: true }]);
		expect(seen.origins).toEqual([{ kind: "free" }]);
	});

	it("is the schema's checked value without resolve, and the host's default with no header", async () => {
		const { dash, seen } = serving();
		await dash.api.queryRun({ body: { query }, headers: as("u1") });
		expect(seen.answered).toEqual([{}]);
	});

	it("refuses what the schema does not take, naming where and never what was sent", async () => {
		const { dash } = serving();
		await expect(
			dash.api.queryRun({ body: { query }, headers: as("u1", { region: 42 }) }),
		).rejects.toMatchObject({
			status: 400,
			code: "CONTEXT_INVALID",
			message: "context.region does not fit what this server takes.",
		});
	});

	it("is refused by the host's resolve as forbidden, with the host's own words", async () => {
		const { dash } = serving(forbidViewAs);
		await expect(
			dash.api.queryRun({ body: { query }, headers: as("u1", { viewAs: "u2" }) }),
		).rejects.toMatchObject({
			status: 403,
			code: "CONTEXT_FORBIDDEN",
			message: "You cannot view as them.",
		});
	});

	it("is read only after sign-in: no viewer is 401 whatever the context says", async () => {
		const { dash } = serving();
		await expect(
			dash.api.queryRun({ body: { query }, headers: as(null, { region: 42 }) }),
		).rejects.toMatchObject({ status: 401, code: "UNAUTHORIZED" });
	});

	it("given to a server call wins over the incoming request's header", async () => {
		const { dash, seen } = serving();
		const request = new Request("http://app.test/x", { headers: as("u1", { region: "us" }) });
		await dash.api.queryRun({ body: { query }, request, context: { region: "eu" } });
		expect(seen.answered).toEqual([{ region: "eu" }]);
	});

	it("given as none to a server call is none, whatever the request's header says", async () => {
		const { dash, seen } = serving();
		const request = new Request("http://app.test/x", { headers: as("u1", { region: "us" }) });
		await dash.api.queryRun({ body: { query }, request, context: undefined });
		expect(seen.answered).toEqual([{}]);
	});

	it("is a host bug when resolve returns what JSON cannot hold: 500 over HTTP, never the value", async () => {
		const { dash } = serving(() => ({ when: new Date(0) }));
		const told: unknown[] = [];
		const response = await deriveDashboards({
			...dash.options,
			onError: (e) => told.push(e),
		}).handler(
			new Request("http://app.test/api/dashboards/query/run", {
				method: "POST",
				headers: as("u1", {}),
				body: JSON.stringify({ query }),
			}),
		);
		expect(response.status).toBe(500);
		expect(await response.json()).toMatchObject({ error: { code: "INTERNAL" } });
		expect(String(told[0])).toContain("context.resolve returned");
	});

	it("marks every answer of a server that takes one as varying by it, sent or not", async () => {
		const { dash } = serving();
		const response = await dash.handler(
			new Request("http://app.test/api/dashboards/query/run", {
				method: "POST",
				headers: as("u1"),
				body: JSON.stringify({ query }),
			}),
		);
		expect(response.headers.get("vary")).toContain(CONTEXT_HEADER);
	});

	it("reaches the host's provider through an agent's tool, given by the host per call", async () => {
		const { dash, seen } = serving();
		const api = dashboardTools(dash).find((tool) => tool.name === "dashboards_api");
		await api?.run(
			{ path: "/query/run", body: { query } },
			{ id: "u1" },
			{ context: { region: "eu" } },
		);
		expect(seen.answered).toEqual([{ region: "eu" }]);
	});

	it("is refused by a server that takes none", async () => {
		const dash = deriveDashboards({
			model,
			connections: { qp: queryProvider({ answer: () => Promise.resolve({ rows: [[1]] }) }) },
			secret: "s".repeat(32),
			viewer: () => ({ id: "u1" }),
			access: { can: () => true },
		});
		await expect(
			dash.api.queryRun({ body: { query }, headers: as("u1", { region: "eu" }) }),
		).rejects.toMatchObject({ status: 400, code: "CONTEXT_INVALID" });
	});

	it("keeps contextual answers out of the cache unless the host says they may be kept", async () => {
		const answered: unknown[] = [];
		const make = (cacheable: boolean) =>
			deriveDashboards({
				model,
				connections: {
					qp: queryProvider({
						answer: (_read, at) => {
							answered.push(at.context);
							return Promise.resolve({ rows: [[1]] });
						},
					}),
				},
				context: { schema: picksSchema, cacheable },
				cache: { ttl: 60 },
				secret: "s".repeat(32),
				viewer: viewerOf,
				access: { can: () => true },
			});
		const off = make(false);
		await off.api.queryRun({ body: { query }, headers: as("u1", { region: "eu" }) });
		await off.api.queryRun({ body: { query }, headers: as("u1", { region: "eu" }) });
		expect(answered).toHaveLength(2);
		answered.length = 0;
		const on = make(true);
		await on.api.queryRun({ body: { query }, headers: as("u1", { region: "eu" }) });
		await on.api.queryRun({ body: { query }, headers: as("u1", { region: "eu" }) });
		await on.api.queryRun({ body: { query }, headers: as("u1", { region: "us" }) });
		await on.api.queryRun({ body: { query }, headers: as("u2", { region: "eu" }) });
		expect(answered).toEqual([{ region: "eu" }, { region: "us" }, { region: "eu" }]);
	});
});
