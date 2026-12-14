import type { DashAdapter } from "@derive-to/dashboards-core";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { createTables, deriveDashboards } from "../src/index";
import { adapter, add, ask, count, idOf, options, published, ready } from "./draft-fixture";
import { call } from "./fixture";
import { pgliteAdapter } from "./pglite-adapter";

beforeAll(() => ready);

describe("editing safely when others edit too", () => {
	it.each([undefined, 2])(
		"cannot publish a draft opened after an empty review with expectedGeneration %s",
		async (expectedGeneration) => {
			const dashboardId = await published("Closed", 1);
			const database: DashAdapter = {
				...adapter,
				transaction: async (run) => {
					database.transaction = (next) => adapter.transaction(next);
					try {
						return await adapter.transaction(run);
					} finally {
						await ask("/dashboards/draft/start", "admin", { dashboardId });
						await ask("/dashboards/draft/apply", "admin", {
							dashboardId,
							expectedRevision: 0,
							commands: [add("later", "replacement")],
						});
					}
				},
			};
			const { handler } = deriveDashboards({ ...options, database });
			const request = {
				dashboardId,
				expectedRevision: 1,
				expectedGeneration,
				head: 1,
				requestId: "stale",
			};
			const stale = await call("/dashboards/draft/publish", "admin", request, { handler });
			const read = await ask("/dashboards/get", "member", { dashboardId });
			const fresh = await ask("/dashboards/draft/preview", "admin", { dashboardId });
			expect([
				stale.status,
				stale.body.error?.code,
				read.body.version,
				fresh.body.revision,
			]).toEqual([409, "DRAFT_CLOSED", 1, 1]);
			expect(fresh.body.doc?.widgets.replacement).toEqual(count);
		},
	);

	it("lets one of two simultaneous edits or publishes win, and answers the other", async () => {
		const id = idOf((await ask("/dashboards/new", "admin", { title: "Race" })).body);
		const [one, two] = await Promise.all([
			ask("/dashboards/draft/apply", "admin", {
				dashboardId: id,
				expectedRevision: 0,
				commands: [add("x1", "x")],
			}),
			ask("/dashboards/draft/apply", "admin", {
				dashboardId: id,
				expectedRevision: 0,
				commands: [add("y1", "y")],
			}),
		]);
		expect([one.status, two.status].toSorted((a, b) => a - b)).toEqual([200, 409]);
		await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "r0",
			head: 0,
		});
		await ask("/dashboards/draft/start", "admin", { dashboardId: id });
		await ask("/dashboards/draft/start", "narrow", { dashboardId: id });
		// Each makes a change; a draft with none publishes nothing.
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add("ax", "ax")],
		});
		await ask("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add("nx", "nx")],
		});
		const results = await Promise.all([
			ask("/dashboards/draft/publish", "admin", {
				dashboardId: id,
				expectedRevision: 1,
				requestId: "r1",
				head: 1,
			}),
			ask("/dashboards/draft/publish", "narrow", {
				dashboardId: id,
				expectedRevision: 1,
				requestId: "r2",
				head: 1,
			}),
		]);
		// One publishes version 2; the other reviewed version 1, so it is told to review again.
		const outcomes = results.map((p) => [p.status, p.body.version, p.body.error?.code]);
		expect(outcomes.toSorted((a, b) => Number(a[0]) - Number(b[0]))).toEqual([
			[200, 2, undefined],
			[409, undefined, "HEAD_MOVED"],
		]);
	});

	it("keeps an unpublished built-in copy another editor still has open when one discards", async () => {
		const own = pgliteAdapter(new PGlite());
		await createTables(own);
		const solo = deriveDashboards({
			...options,
			database: own,
			access: { can: () => true },
		});
		const at = (path: string, viewer: string, body: unknown) =>
			call(path, viewer, body, { handler: solo.handler });
		const id = "default:tasks";
		await at("/dashboards/draft/start", "admin", { dashboardId: id });
		await at("/dashboards/draft/start", "narrow", { dashboardId: id });
		await at("/dashboards/draft/discard", "admin", { dashboardId: id, expectedRevision: 0 });
		const still = await at("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add("n1", "n")],
		});
		expect(still.status).toBe(200);
	});

	it("only acknowledges command retries in the draft generation they name", async () => {
		const id = await published("An older draft generation", 1);
		const first = (await ask("/dashboards/draft/start", "admin", { dashboardId: id })).body;
		const apply = {
			dashboardId: id,
			expectedRevision: first.revision,
			expectedGeneration: first.generation,
			commands: [add("same-command", "generation-check")],
		};
		expect((await ask("/dashboards/draft/apply", "admin", apply)).status).toBe(200);
		expect((await ask("/dashboards/draft/apply", "admin", apply)).body.acknowledged).toEqual([
			"same-command",
		]);
		await ask("/dashboards/draft/discard", "admin", { dashboardId: id, expectedRevision: 1 });
		const next = (await ask("/dashboards/draft/start", "admin", { dashboardId: id })).body;
		expect(next.revision).toBe(first.revision);
		expect(next.generation).not.toBe(first.generation);
		const stale = await ask("/dashboards/draft/apply", "admin", apply);
		expect([stale.status, stale.body.error?.code]).toEqual([409, "DRAFT_CONFLICT"]);
		const current = await ask("/dashboards/draft/apply", "admin", {
			...apply,
			expectedGeneration: next.generation,
		});
		expect(current.status).toBe(200);
		const staleRetry = await ask("/dashboards/draft/apply", "admin", apply);
		expect([staleRetry.status, staleRetry.body.error?.code]).toEqual([409, "DRAFT_CONFLICT"]);
	});

	it("keeps a built-in draft generation when the last editor discards", async () => {
		const dashboardId = "default:tasks";
		const start = () => ask("/dashboards/draft/start", "admin", { dashboardId });
		const original = (await start()).body;
		const discarded = await ask("/dashboards/draft/discard", "admin", {
			dashboardId,
			expectedRevision: original.revision,
		});
		expect([discarded.status, discarded.body.removed]).toEqual([200, false]);
		const read = (await ask("/dashboards/get", "admin", { dashboardId })).body;
		expect(read.version).toBe(0);
		expect(read.hasDraft).toBeUndefined();
		const next = (await start()).body;
		expect(next.revision).toBe(original.revision);
		expect(next.generation).not.toBe(original.generation);
		const stale = await ask("/dashboards/draft/apply", "admin", {
			dashboardId,
			expectedRevision: original.revision,
			expectedGeneration: original.generation,
			commands: [add("before-discard", "stale")],
		});
		expect([stale.status, stale.body.error?.code]).toEqual([409, "DRAFT_CONFLICT"]);
		await ask("/dashboards/draft/discard", "admin", {
			dashboardId,
			expectedRevision: next.revision,
		});
	});

	it("refuses old-generation writes against a replacement draft at the same revision", async () => {
		const dashboardId = await published("Guard every draft write", 1);
		const start = () => ask("/dashboards/draft/start", "admin", { dashboardId });
		const apply = (command: string) =>
			ask("/dashboards/draft/apply", "admin", {
				dashboardId,
				expectedRevision: 0,
				commands: [add(command, command)],
			});
		const old = (await start()).body;
		await apply("old-draft");
		const stale = { dashboardId, expectedGeneration: old.generation, expectedRevision: 1 };
		await ask("/dashboards/draft/discard", "admin", stale);
		const current = (await start()).body;
		await apply("fresh-draft");
		for (const [path, extra] of [
			["undo", {}],
			["discard", {}],
			["rebase", { head: 1 }],
			["publish", { head: 1, requestId: "old-generation" }],
		] as const) {
			// oxlint-disable-next-line no-await-in-loop -- exercises writes on the same draft
			const result = await ask(`/dashboards/draft/${path}`, "admin", { ...stale, ...extra });
			expect([result.status, result.body.error?.code]).toEqual([409, "DRAFT_CONFLICT"]);
		}
		const preview = (await ask("/dashboards/draft/preview", "admin", { dashboardId })).body;
		expect(preview.generation).toBe(current.generation);
		expect((await start()).body.doc?.widgets["fresh-draft"]).toBeDefined();
	});

	it("checks access on every named query of a new widget, not only the main one", async () => {
		const id = "default:tasks";
		await ask("/dashboards/draft/start", "narrow", { dashboardId: id });
		const hidden = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "n", measure: "task.count" }],
			dimensions: [{ id: "s", member: "task.status" }],
		};
		const refused = await ask("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [
				{ ...add("q1", "q"), widget: { ...count, queries: { ...count.queries, side: hidden } } },
			],
		});
		expect([refused.status, refused.body.error?.code]).toEqual([403, "FORBIDDEN"]);
		await ask("/dashboards/draft/discard", "narrow", { dashboardId: id, expectedRevision: 0 });
	});
});
