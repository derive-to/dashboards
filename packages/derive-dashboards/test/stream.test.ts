import { AsyncLocalStorage } from "node:async_hooks";
import { setImmediate, setTimeout } from "node:timers/promises";
import { BASE_ERROR_CODES, type Doc, defineModel } from "@derive-to/dashboards-core";
import { describe, expect, it, vi } from "vitest";
import { deriveDashboards, postgresConnection } from "../src/index";
import { streamLines } from "../src/tiles";
import { call, dash, db, doc, fixtureOptions } from "./fixture";

describe("tiles by reference", () => {
	it("streams one line per tile, then done", async () => {
		const response = await dash.handler(
			new Request("http://app.test/api/dashboards/dashboards/tiles", {
				method: "POST",
				headers: { "x-viewer": "admin" },
				body: JSON.stringify({
					dashboardId: "default:tasks",
					tiles: [{ widgetId: "byStatus" }, { widgetId: "nope" }],
				}),
			}),
		);
		expect(response.headers.get("content-type")).toBe("application/x-ndjson; charset=utf-8");
		const lines = (await response.text())
			.trim()
			.split("\n")
			.map((l): unknown => JSON.parse(l));
		expect(lines).toHaveLength(3);
		expect(lines).toContainEqual({
			i: 1,
			ok: false,
			error: { code: "TILE_UNKNOWN", message: 'There is no widget "nope".' },
		});
		expect(lines).toContainEqual(expect.objectContaining({ i: 0, ok: true }));
		expect(lines.at(-1)).toEqual({ done: true });
	});

	it("answers one tile as JSON, and refuses an unknown one with its code", async () => {
		const one = await call("/dashboards/tile", "member", {
			dashboardId: "default:tasks",
			widgetId: "byStatus",
		});
		expect(one.body).toMatchObject({
			rows: [
				["done", { t: "int", v: "1" }],
				["open", { t: "int", v: "1" }],
			],
		});
		expect(
			await call("/dashboards/tile", "member", { dashboardId: "default:tasks", widgetId: "nope" }),
		).toMatchObject({ status: 400, body: { error: { code: "TILE_UNKNOWN" } } });
	});

	it("gives every answer a receipt of what was read and under which filter", async () => {
		const one = await call("/dashboards/tile", "admin", {
			dashboardId: "default:tasks",
			widgetId: "byStatus",
			picks: { status: { op: "equals", values: ["open"] } },
		});
		expect(one.body).toMatchObject({
			status: "complete",
			receipt: {
				provider: "builtin",
				trust: "builtin",
				sources: ["task"],
				answeredBy: "base",
				calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
				rowsReturned: 1,
				filter: { all: [{ member: "task.status", op: "equals", values: ["open"] }] },
				coverage: { applied: ["status"], dropped: [] },
				warnings: [],
			},
		});
		expect(one.body).toHaveProperty("receipt.queryHash", expect.stringMatching(/^[0-9a-f]{64}$/u));
	});
});

describe("what a host keeps for a request", () => {
	const signedIn = new AsyncLocalStorage<string>();
	const readBy: (string | undefined)[] = [];
	const ids = Array.from({ length: 12 }, (_, i) => `tile${String(i)}`);
	const { options } = fixtureOptions({
		...doc,
		tabs: [
			{
				id: "main",
				title: "Main",
				layout: ids.map((widget, y) => ({ widget, x: 0, y, w: 6, h: 1 })),
			},
		],
		widgets: Object.fromEntries(
			ids.map((id, i) => [
				id,
				{
					kind: "table" as const,
					title: id,
					queries: {
						main: {
							kind: "aggregate" as const,
							source: "task",
							measures: [{ id: "n", measure: "task.count" }],
							dimensions: [{ id: "s", member: "task.status" }],
							limit: i + 1,
						},
					},
				},
			]),
		),
	});
	const { handler } = deriveDashboards({
		...options,
		connections: {
			main: postgresConnection({
				run: async (text, params) => {
					readBy.push(signedIn.getStore());
					return (await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows;
				},
			}),
		},
	});

	const tiles = ids.map((widgetId) => ({ widgetId }));
	const asks: [string, object][] = [
		["/dashboards/open", { tiles }],
		["/dashboards/open", { tab: { first: 6, after: 6 } }],
		["/dashboards/tiles", { tiles }],
		["/dashboards/tiles", { tiles: tiles.slice(0, 6), after: tiles.slice(6) }],
	];
	/** Asks as an admin. Its first line waits to be read, as behind a host's own middleware. */
	const answered = async (path: string, body: object) => {
		readBy.length = 0;
		const response = await signedIn.run("admin", () =>
			handler(
				new Request(`http://app.test/api/dashboards${path}`, {
					method: "POST",
					headers: { "x-viewer": "admin" },
					body: JSON.stringify({ dashboardId: "default:tasks", ...body }),
				}),
			),
		);
		await setImmediate();
		return response;
	};

	it.each(asks)(
		"is there for every tile of %s %j, whoever reads the answer",
		async (path, body) => {
			const response = await answered(path, body);
			const text = await signedIn.run("another", () => response.text());
			const lines = text
				.trim()
				.split("\n")
				.map((line) => JSON.parse(line) as { i?: number; ok?: boolean })
				.filter((line) => line.i !== undefined);
			expect(lines.filter((line) => line.ok === true)).toHaveLength(ids.length);
			expect(readBy).toEqual(ids.map(() => "admin"));
		},
	);

	it("is let go with a client that leaves before it reads", async () => {
		const { body } = await answered("/dashboards/tiles", { tiles });
		const reader = body?.getReader();
		await reader?.read();
		await reader?.cancel();
		const { length } = readBy;
		await setTimeout(50);
		expect(readBy).toHaveLength(length);
	});
});

describe("a tile that fails in the database", () => {
	// The model names a column the table lacks, so the database refuses that tile's statement
	// with a message of its own, which names the column.
	const told: unknown[] = [];
	const { options } = fixtureOptions();
	const { task } = options.model.sources;
	const missing = { kind: "string", column: "no_such_column", collation: "binary" } as const;
	const byMissing = {
		kind: "aggregate",
		source: "task",
		measures: [{ id: "n", measure: "task.count" }],
		dimensions: [{ id: "s", member: "task.missing" }],
	} as const;
	const document: Doc = {
		...doc,
		widgets: {
			...doc.widgets,
			broken: { kind: "bar", title: "Broken", queries: { main: byMissing } },
		},
	};
	const broken = deriveDashboards({
		...options,
		model: defineModel({
			...options.model,
			sources: { task: { ...task, dimensions: { ...task.dimensions, missing } } },
		}),
		onError: (error) => {
			told.push(error);
		},
		dashboards: [{ key: "tasks", document }],
	});
	const internal = { code: "INTERNAL", message: BASE_ERROR_CODES.INTERNAL.message };
	const free = (member: string) => ({
		kind: "aggregate",
		source: "task",
		measures: [{ id: "m1", measure: "task.count" }],
		dimensions: [{ id: "d1", member }],
	});

	it.each([{ order: ["byStatus", "broken"] }, { order: ["broken", "byStatus"] }])(
		"is its own line of the stream, and the other tile still answers ($order)",
		async ({ order }) => {
			told.length = 0;
			const response = await call(
				"/dashboards/tiles",
				"admin",
				{ dashboardId: "default:tasks", tiles: order.map((widgetId) => ({ widgetId })) },
				{ handler: broken.handler },
			);
			// `call` reads the stream to its end and holds it to its last line, `{ done: true }`.
			const at = order.indexOf("broken");
			expect(response.body.results[at]).toEqual({ error: internal });
			expect(response.body.results[1 - at]).toMatchObject({ rows: expect.any(Array) });
			// The database's own words go to the host, and never to the page.
			expect(told.map(String)).toEqual([expect.stringContaining("no_such_column")]);
			expect(JSON.stringify(response.body)).not.toContain("no_such_column");
		},
	);

	it("is its own line of a batch of free queries too", async () => {
		told.length = 0;
		const response = await call(
			"/query/batch",
			"admin",
			{ queries: [free("task.missing"), free("task.status")] },
			{ handler: broken.handler },
		);
		expect(response.body.results[0]).toEqual({ error: internal });
		expect(response.body.results[1]).toMatchObject({ rows: expect.any(Array) });
		expect(told).toHaveLength(1);
	});

	it("answers the single-tile endpoint with the same code", async () => {
		const one = await call(
			"/dashboards/tile",
			"admin",
			{ dashboardId: "default:tasks", widgetId: "broken" },
			{ handler: broken.handler },
		);
		expect(one).toEqual({ status: 500, body: { error: internal } });
	});
});

describe("streaming lines", () => {
	/** No job of these fails. */
	const said = () => ({ code: "INTERNAL", message: "" });

	/** Ten jobs that each finish when told to, counting how many run at once. */
	function jobs() {
		const state = { running: 0, most: 0, started: 0 };
		const finish: (() => void)[] = [];
		const list = Array.from({ length: 10 }, (_, i) => async () => {
			state.started++;
			state.running++;
			state.most = Math.max(state.most, state.running);
			await new Promise<void>((resolve) => {
				finish.push(resolve);
			});
			state.running--;
			return i;
		});
		return { state, finish, list };
	}

	it("runs at most the width at once and yields each answer as it finishes", async () => {
		const { state, finish, list } = jobs();
		const lines = streamLines(list, { width: 3 }, said);
		const got: unknown[] = [];
		const drained = (async () => {
			for await (const line of lines) got.push(line);
		})();
		// Finish the oldest running job, one at a time, until all ten are done.
		for (let round = 0; round < 10; round++) {
			// oxlint-disable-next-line no-await-in-loop -- each round waits for the stream to move
			await vi.waitFor(() => {
				expect(finish.length).toBeGreaterThan(round);
			});
			finish[round]?.();
		}
		await drained;
		expect(state.most).toBe(3);
		const answers = Array.from({ length: 10 }, (_, i) => ({ i, ok: true, result: i }));
		expect(got).toEqual([...answers, { done: true }]);
	});

	it("starts no more jobs once the reader stops", async () => {
		const { state, finish, list } = jobs();
		const lines = streamLines(list, { width: 2 }, said);
		const first = lines.next();
		await vi.waitFor(() => {
			expect(finish).toHaveLength(2);
		});
		finish[0]?.();
		expect(await first).toMatchObject({ value: { i: 0, ok: true, result: 0 } });
		await lines.return(null);
		expect(state.started).toBe(3);
	});
});
