import type { DashOptions, GroupedRead, ReadContext } from "@derive-to/dashboards-core";
import { memorySource } from "@derive-to/dashboards-core/conformance";
import { describe, expect, it } from "vitest";
import { customSource, deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";

/**
 * A host's own data layer behind a connection: the same answers as the database, under the
 * same access, with the cache, receipt, deadline and abort applying to it.
 */
const TASKS = [
	{ id: "t1", org_id: "a", owner: "u1", status: "done", created_at: "2026-11-01T10:00:00Z" },
	{ id: "t2", org_id: "a", owner: "u2", status: "done", created_at: "2026-11-02T10:00:00Z" },
	{ id: "t3", org_id: "a", owner: "u2", status: "open", created_at: "2026-11-03T10:00:00Z" },
	{ id: "t4", org_id: "b", owner: "u9", status: "open", created_at: "2026-11-03T10:00:00Z" },
];

const byStatus = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
	dimensions: [{ id: "d1", member: "task.status" }],
	limit: 1,
	other: true,
	total: true,
};

/** A handler whose one connection is a custom source; each request it was asked is kept. */
function customDash(
	answer = memorySource({ task: TASKS }).answer,
	more: Pick<DashOptions, "cache" | "query"> & { records?: false } = {},
) {
	const asked: { request: GroupedRead; context: ReadContext }[] = [];
	const { records: withRecords, ...rest } = more;
	const memory = memorySource({ task: TASKS });
	const source = customSource({
		answer: (request, context) => {
			asked.push({ request, context });
			return answer(request, context);
		},
		...(withRecords === false
			? {}
			: { records: (r, c) => memory.records?.(r, c) ?? Promise.resolve([]) }),
	});
	const dash = deriveDashboards({
		...fixtureOptions().options,
		connections: { main: source },
		...rest,
	});
	return { dash, asked };
}

/** Any records cursor: opaque text. */
const CURSOR: unknown = expect.any(String);

describe("a custom source", () => {
	it("answers as the database does, viewer by viewer, tenant and policy applied", async () => {
		const { dash } = customDash();
		for (const viewer of ["admin", "member", "other"]) {
			// oxlint-disable-next-line no-await-in-loop -- one viewer at a time
			const [custom, sql] = await Promise.all([
				call("/query/run", viewer, { query: byStatus }, { handler: dash.handler }),
				call("/query/run", viewer, { query: byStatus }),
			]);
			expect(custom.body.rows).toEqual(sql.body.rows);
			expect(custom.status).toBe(200);
		}
	});

	it("says in the receipt that the host's data layer answered, and what it read", async () => {
		const { dash } = customDash();
		const answer = await call(
			"/query/run",
			"admin",
			{ query: byStatus },
			{ handler: dash.handler },
		);
		expect(answer.body.receipt).toMatchObject({
			provider: "custom",
			trust: "external",
			sources: ["task"],
			consistency: "statement",
		});
	});

	it("is answered from the result cache for an equal request", async () => {
		const { dash, asked } = customDash(undefined, { cache: { ttl: 60 } });
		const ask = () => call("/query/run", "admin", { query: byStatus }, { handler: dash.handler });
		expect((await ask()).body.receipt).toMatchObject({ cache: "miss" });
		const reads = asked.length;
		expect((await ask()).body.receipt).toMatchObject({ cache: "hit", answeredBy: "cache" });
		expect(asked.length).toBe(reads);
	});

	it("is told the request's abort signal and deadline, and is cut off at the deadline", async () => {
		const never = () =>
			new Promise<never>(() => {
				// A data layer that never answers.
			});
		const { dash, asked } = customDash(never, { query: { deadlineMs: 30 } });
		const answer = await call(
			"/query/run",
			"admin",
			{ query: byStatus },
			{ handler: dash.handler },
		);
		expect(answer).toMatchObject({ status: 504, body: { error: { code: "QUERY_TIMEOUT" } } });
		expect(asked[0]?.context.signal).toBeInstanceOf(AbortSignal);
		expect(asked[0]?.context.deadline).toBeGreaterThan(Date.now() - 1000);
	});

	it("serves the rows behind a tile, and refuses them with a reason when it has no records", async () => {
		const body = { dashboardId: "default:tasks", widgetId: "byStatus", limit: 1 };
		const { dash } = customDash();
		const page = await call("/dashboards/records", "member", body, { handler: dash.handler });
		expect(page.body).toMatchObject({
			rows: [["open", "2026-11-03T10:00:00.000000Z"]],
			next: CURSOR,
		});
		const none = customDash(undefined, { records: false });
		const refused = await call("/dashboards/records", "member", body, {
			handler: none.dash.handler,
		});
		expect(refused.body).toMatchObject({ error: { code: "RECORDS_UNAVAILABLE" } });
	});

	it("is accepted at startup, beside the database connections", () => {
		expect(() => customDash()).not.toThrow();
	});
});
