import type { Viewer } from "@derive-to/dashboards-core";
import { PGlite } from "@electric-sql/pglite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTables, deriveDashboards, postgresStore } from "../src/index";
import { addDashboardTools, dashboardTools } from "../src/mcp/index";
import { fixtureOptions } from "./fixture";

/**
 * The two tools through a real MCP client and server: listed with their hints, asked a
 * question by labels, a dashboard opened and read out, a dashboard made through the API, and
 * refusals that say what to do instead.
 */
const storeDb = new PGlite();
const rowsOf = (db: Pick<PGlite, "query">) => async (text: string, params: readonly unknown[]) =>
	(await db.query<Record<string, unknown>>(text, [...params])).rows;
const store = postgresStore({
	run: rowsOf(storeDb),
	transaction: (fn) => storeDb.transaction((tx) => fn(rowsOf(tx))),
});
const dash = deriveDashboards({
	...fixtureOptions().options,
	database: store,
});
/** The admin of the fixture's org a, who sees every task there. */
const admin = { id: "u1", tenant: { org: "a" }, roles: ["admin"] } satisfies Viewer;
let signedIn: { id: string; tenant: { org: string }; roles: string[] } | null = admin;
const client = new Client({ name: "test", version: "1.0.0" });

beforeAll(async () => {
	await createTables(store);
	const server = new McpServer({ name: "acme", version: "1.0.0" });
	addDashboardTools(server, dash, {
		viewer: () => signedIn,
		linkFor: (id) => `https://app.test/d/${id}`,
	});
	const [a, b] = InMemoryTransport.createLinkedPair();
	await Promise.all([server.connect(a), client.connect(b)]);
});
afterAll(async () => {
	await client.close();
	await storeDb.close();
});

/** The text a tool answered, and whether it was an error. */
async function call(name: string, args: Record<string, unknown>) {
	const result = await client.callTool({ name, arguments: args });
	const content = result.content as { type: string; text: string }[];
	return { text: content.map((c) => c.text).join("\n"), error: result.isError === true };
}

describe("dashboards in an MCP server", () => {
	it("lists two tools, the query one read only", async () => {
		const { tools } = await client.listTools();
		expect(tools.map((t) => [t.name, t.annotations?.readOnlyHint])).toEqual([
			["dashboards_query", true],
			["dashboards_api", false],
		]);
		expect(tools[1]?.description).toContain("POST /dashboards/draft/publish");
	});

	it("describes the data and answers a question named by labels", async () => {
		expect((await call("dashboards_query", { op: "describe" })).text).toContain(
			"Tasks (task.count",
		);
		const answer = await call("dashboards_query", {
			op: "ask",
			query: {
				source: "task",
				measures: [{ id: "m0", measure: "Tasks" }],
				dimensions: [{ id: "d0", member: "status" }],
			},
		});
		expect(answer.error).toBe(false);
		expect(answer.text).toContain("| done | 2 |");
		expect(answer.text).toContain("| open | 1 |");
	});

	it("takes the calls docs/mcp.md shows: entries with no ids, or any ids, references following", async () => {
		const query = {
			source: "task",
			measures: [{ measure: "Tasks" }],
			dimensions: [{ member: "status" }],
		};
		const asked = await call("dashboards_query", { op: "ask", query });
		expect(asked.error).toBe(false);
		expect(asked.text).toContain("| done | 2 |");
		const rows = await call("dashboards_query", {
			op: "rows",
			query: { source: "task", measures: [{ measure: "Tasks" }] },
			limit: 20,
		});
		expect(rows.error).toBe(false);
		const named = await call("dashboards_query", {
			op: "ask",
			query: {
				...query,
				measures: [{ id: "tasks", measure: "Tasks" }],
				dimensions: [
					{ id: "by", member: "status", limit: 1, rankBy: { by: "tasks", dir: "desc" } },
				],
			},
		});
		expect(named.error).toBe(false);
		expect(named.text).toContain("| done | 2 |");
		expect(named.text).not.toContain("| open |");
	});

	it('takes a filter as a list of conditions, and "is set" with no values', async () => {
		const asked = await call("dashboards_query", {
			op: "ask",
			query: {
				source: "task",
				measures: [{ measure: "Tasks" }],
				filters: [
					{ member: "status", op: "equals", values: ["done"] },
					{ member: "status", op: "set" },
				],
			},
		});
		expect(asked.error).toBe(false);
		expect(asked.text).toContain("| 2 |");
	});

	it("opens a dashboard by title, every tile answered, with its link", async () => {
		const opened = await call("dashboards_query", { op: "open", dashboard: "Tasks" });
		expect(opened.text).toContain("# Tasks\nhttps://app.test/d/default:tasks");
		expect(opened.text).toContain("### By status");
		expect(opened.text).toContain("| done | 2 |");
	});

	it("reaches any endpoint through the API tool, as the agent acting for the person", async () => {
		const made = await call("dashboards_api", {
			path: "/dashboards/new",
			body: { title: "Agent's" },
		});
		expect(made.error).toBe(false);
		const listed = await call("dashboards_query", { op: "list" });
		expect(listed.text).toContain("| Agent's |");
	});

	// A question that answered well is kept as a widget as it was asked: the command's query
	// leaves out its kind and every id, and gives its filters as a list (`writtenQuery`).
	it("saves a question as a widget as it was asked, and the tile answers what it answered", async () => {
		type Answer = {
			dashboardId?: string;
			head?: number;
			document?: { widgets: Record<string, { queries: Record<string, unknown> }> };
		};
		const api = async (path: string, body: Record<string, unknown>) => {
			const answered = await call("dashboards_api", { path, body });
			expect([path, answered.error]).toEqual([path, false]);
			return JSON.parse(answered.text) as Answer;
		};
		const query = {
			source: "task",
			measures: [{ measure: "task.count" }],
			dimensions: [{ member: "task.status" }],
			filters: [{ member: "task.status", op: "set" }],
			order: [{ by: "m1", dir: "desc" }],
		};
		const asked = await call("dashboards_query", { op: "ask", query });
		const { dashboardId } = await api("/dashboards/new", { title: "Asked, then kept" });
		const widget = { kind: "bar", title: "By status", queries: { main: query } };
		const at = { x: 0, y: 0, w: 6, h: 4 };
		await api("/dashboards/draft/apply", {
			dashboardId,
			expectedRevision: 0,
			commands: [{ commandId: "w", type: "widget.add", tab: "main", id: "by-status", widget, at }],
		});
		const { head } = await api("/dashboards/draft/preview", { dashboardId });
		await api("/dashboards/draft/publish", {
			dashboardId,
			expectedRevision: 1,
			requestId: "p",
			head,
		});
		const kept = await api("/dashboards/get", { dashboardId });
		expect(kept.document?.widgets["by-status"]?.queries["main"]).toEqual({
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [{ id: "d1", member: "task.status" }],
			filters: { id: "f1", all: [{ id: "f2", member: "task.status", op: "set", values: [] }] },
			order: [{ id: "o1", by: "m1", dir: "desc" }],
		});
		const opened = await call("dashboards_query", { op: "open", dashboard: "Asked, then kept" });
		expect(asked.error).toBe(false);
		expect(opened.text).toContain(`### By status\n${asked.text}`);
	});

	it("refuses with the names that would work, and a call with no one signed in", async () => {
		const wrong = await call("dashboards_query", {
			op: "ask",
			query: { source: "task", measures: [{ id: "m0", measure: "Revenue" }] },
		});
		expect(wrong.error).toBe(true);
		expect(wrong.text).toContain('There is no measure "Revenue". Use one of: Tasks (task.count)');
		// An id core's `parseMemberId` refuses is not passed on as a field.
		const deep = await call("dashboards_query", {
			op: "ask",
			query: {
				source: "task",
				measures: [{ id: "m0", measure: "Tasks" }],
				dimensions: [{ id: "by", member: "task.a.b.c" }],
			},
		});
		expect(deep.text).toContain('There is no field "task.a.b.c"');
		signedIn = null;
		const nobody = await call("dashboards_query", { op: "list" });
		signedIn = admin;
		expect(nobody).toEqual({ text: "UNAUTHORIZED: sign in to use dashboards.", error: true });
	});

	it("checks input itself as plain data, for frameworks that do not", async () => {
		const [query] = dashboardTools(dash);
		const result = await query?.run({ op: "summarize" }, admin);
		expect(result?.isError).toBe(true);
		expect(result?.content[0]?.text).toMatch(/^BODY_INVALID: .*op/su);
	});

	it("answers each person from their own tenant and rows, and names a field the tool does not take", async () => {
		const ask = {
			op: "ask",
			query: { source: "task", measures: [{ id: "m0", measure: "Tasks" }] },
		};
		expect((await call("dashboards_query", ask)).text).toContain("| 3 |");
		signedIn = { id: "u9", tenant: { org: "b" }, roles: ["admin"] };
		const other = await call("dashboards_query", ask);
		signedIn = { id: "u2", tenant: { org: "a" }, roles: [] };
		const member = await call("dashboards_query", { ...ask, op: "rows" });
		signedIn = admin;
		expect(other.text).toContain("| 1 |");
		// A member sees only their own tasks: t2 and t3.
		expect(member.text.match(/2026-11-0[23]/gu)).toHaveLength(2);
		expect(member.text).not.toContain("2026-11-01");
		const stray = await call("dashboards_query", { op: "open", dashboardId: "x" });
		expect(stray.error).toBe(true);
		expect(stray.text).toMatch(/dashboardId/u);
	});

	it("never shows the model an unexpected error's own message", async () => {
		const logged: unknown[] = [];
		const broken = {
			...dash,
			api: {
				...dash.api,
				meta: () => Promise.reject(new Error('relation "secret_salaries" does not exist')),
			},
		};
		const [query] = dashboardTools(broken, {
			onError: (e) => {
				logged.push(e);
			},
		});
		const result = await query?.run({ op: "describe" }, admin);
		expect(result?.isError).toBe(true);
		expect(result?.content[0]?.text).toBe(
			"INTERNAL: Something went wrong answering this. It was logged.",
		);
		expect(logged).toHaveLength(1);
	});
});
