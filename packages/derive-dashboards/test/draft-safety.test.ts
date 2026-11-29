import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { createTables, deriveDashboards } from "../src/index";
import { add, ask, count, idOf, options, published, ready } from "./draft-fixture";
import { call } from "./fixture";
import { pgliteAdapter } from "./pglite-adapter";

beforeAll(() => ready);

describe("editing safely when others edit too", () => {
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
		const published = await Promise.all([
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
		const outcomes = published.map((p) => [p.status, p.body.version, p.body.error?.code]);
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
