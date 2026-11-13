import type {
	DashboardResponse,
	Draft,
	PublishResponse,
	Resource,
	Viewer,
	Widget,
} from "@derive-dashboards/core";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { deriveDashboards, migrate } from "../src/index";
import { call, fixtureOptions } from "./fixture";
import { pgliteAdapter } from "./pglite-adapter";

const store = new PGlite();
const adapter = pgliteAdapter(store);
beforeAll(() => migrate(adapter));

/** Admins (u1) manage; members (u2) only view; the narrow admin (u3) edits but cannot read status. */
const { options } = fixtureOptions();
const dash = deriveDashboards({
	...options,
	database: adapter,
	access: {
		can: (viewer: Viewer, verb: string, resource: Resource) => {
			if (viewer.id === "u2") return verb === "view";
			if (verb === "manage") return viewer.id === "u1";
			return !(viewer.id === "u3" && resource.kind === "member" && resource.id === "task.status");
		},
	},
});
/** Any of the answers these endpoints give, read field by field. */
type Body = Partial<
	Draft &
		DashboardResponse &
		PublishResponse & {
			draft: Draft;
			acknowledged: string[];
			rows: unknown;
			error: { code: string };
		}
>;
const ask = async (path: string, viewer: string, body?: unknown) => {
	const response = await call(path, viewer, body, { handler: dash.handler });
	// Each test reads the fields it is about.
	// Each test reads the fields of the response it expects.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	return response as { status: number; body: Body };
};

const widgetIds = (body: Body) => Object.keys(body.document?.widgets ?? {}).toSorted();
const idOf = (body: Body) => body.dashboardId ?? "";

const count: Widget = {
	kind: "number",
	title: "Tasks",
	queries: {
		main: { kind: "aggregate", source: "task", measures: [{ id: "n", measure: "task.count" }] },
	},
};
const add = (commandId: string, id: string) => ({
	commandId,
	type: "widget.add",
	tab: "main",
	id,
	widget: count,
	at: { x: 0, y: 4, w: 3, h: 2 },
});

describe("editing a dashboard as a draft", () => {
	it("edits a built-in: viewers see the built-in until the draft is published", async () => {
		const start = await ask("/dashboards/edit", "admin", { dashboardId: "default:tasks" });
		expect(start.body).toMatchObject({ revision: 0, baseVersion: 0, generation: 1 });
		const applied = await ask("/dashboards/draft/apply", "admin", {
			dashboardId: "default:tasks",
			baseRevision: 0,
			commands: [add("c1", "total")],
		});
		expect(applied.body.draft?.doc.widgets).toHaveProperty("total");
		const seen = await ask("/dashboards/get", "member", { dashboardId: "default:tasks" });
		expect(seen.body).toMatchObject({ version: 0, can: { edit: false, manage: false } });
		expect(seen.body.document?.widgets).not.toHaveProperty("total");
		const tile = await ask("/dashboards/tile", "admin", {
			dashboardId: "default:tasks",
			widgetId: "total",
			draft: true,
		});
		expect(tile.body.rows).toEqual([[{ t: "int", v: "3" }]]);
		const published = await ask("/dashboards/draft/publish", "admin", {
			dashboardId: "default:tasks",
			expectedRevision: 1,
			requestId: "p1",
		});
		expect(published.body).toMatchObject({ version: 1 });
		const after = await ask("/dashboards/get", "member", { dashboardId: "default:tasks" });
		expect(after.body).toMatchObject({ version: 1 });
		expect(after.body.document?.widgets).toHaveProperty("total");
	});

	it("replays a second editor's changes on a newer version, and refuses one that no longer applies", async () => {
		const id = "default:tasks";
		await ask("/dashboards/edit", "admin", { dashboardId: id });
		await ask("/dashboards/edit", "narrow", { dashboardId: id });
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			baseRevision: 0,
			commands: [add("a1", "a")],
		});
		await ask("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			baseRevision: 0,
			commands: [add("b1", "b")],
		});
		expect(
			(
				await ask("/dashboards/draft/publish", "admin", {
					dashboardId: id,
					expectedRevision: 1,
					requestId: "p2",
				})
			).body,
		).toMatchObject({ version: 2 });
		const second = await ask("/dashboards/draft/publish", "narrow", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "p3",
		});
		expect(second.body).toMatchObject({ version: 3, replayedOn: 2 });
		const final = await ask("/dashboards/get", "member", { dashboardId: id });
		expect(widgetIds(final.body)).toEqual(["a", "b", "byStatus", "total"]);

		await ask("/dashboards/edit", "admin", { dashboardId: id });
		await ask("/dashboards/edit", "narrow", { dashboardId: id });
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			baseRevision: 0,
			commands: [{ commandId: "r1", type: "widget.remove", id: "a" }],
		});
		await ask("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			baseRevision: 0,
			commands: [{ commandId: "u1", type: "widget.update", id: "a", title: "Renamed" }],
		});
		await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "p4",
		});
		const refused = await ask("/dashboards/draft/publish", "narrow", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "p5",
		});
		expect([refused.status, refused.body.error?.code]).toEqual([409, "REPLAY_REFUSED"]);
	});

	it("applies a retried command once, refuses a reused id, and returns the same version for a retried publish", async () => {
		const made = await ask("/dashboards/new", "admin", { title: "Weekly" });
		const id = idOf(made.body);
		const once = { dashboardId: id, baseRevision: 0, commands: [add("k1", "k")] };
		expect((await ask("/dashboards/draft/apply", "admin", once)).body.draft?.revision).toBe(1);
		const again = await ask("/dashboards/draft/apply", "admin", { ...once, baseRevision: 1 });
		expect(again.body).toMatchObject({ acknowledged: ["k1"], draft: { revision: 1 } });
		const reused = await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			baseRevision: 1,
			commands: [add("k1", "other")],
		});
		expect(reused.body.error?.code).toBe("DUPLICATE_COMMAND_ID");
		const stale = await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			baseRevision: 0,
			commands: [add("k2", "z")],
		});
		expect(stale.body.error?.code).toBe("DRAFT_CONFLICT");
		const publish = { dashboardId: id, expectedRevision: 1, requestId: "w1" };
		expect((await ask("/dashboards/draft/publish", "admin", publish)).body).toMatchObject({
			version: 1,
		});
		expect((await ask("/dashboards/draft/publish", "admin", publish)).body).toMatchObject({
			version: 1,
		});
	});

	it("drops a new dashboard that is discarded before its first publish", async () => {
		const id = idOf((await ask("/dashboards/new", "admin", { title: "Scratch" })).body);
		await ask("/dashboards/draft/discard", "admin", { dashboardId: id, expectedRevision: 0 });
		expect((await ask("/dashboards/get", "admin", { dashboardId: id })).status).toBe(404);
	});

	it("refuses edits a viewer may not make: no edit, a widget over data they cannot read, a lock without manage, a malformed command", async () => {
		const id = "default:tasks";
		expect((await ask("/dashboards/edit", "member", { dashboardId: id })).status).toBe(403);
		await ask("/dashboards/edit", "narrow", { dashboardId: id });
		const byStatus = {
			...count,
			queries: {
				main: { ...count.queries["main"], dimensions: [{ id: "s", member: "task.status" }] },
			},
		};
		const hidden = await ask("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			baseRevision: 0,
			commands: [{ ...add("h1", "h"), widget: byStatus }],
		});
		expect([hidden.status, hidden.body.error?.code]).toEqual([403, "FORBIDDEN"]);
		const lock = await ask("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			baseRevision: 0,
			commands: [{ commandId: "l1", type: "lock.remove", id: "x" }],
		});
		expect([lock.status, lock.body.error?.code]).toEqual([403, "FORBIDDEN"]);
		const odd = await ask("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			baseRevision: 0,
			commands: [{ commandId: "o1", type: "widget.explode" }],
		});
		expect([odd.status, odd.body.error?.code]).toEqual([400, "EDIT_REFUSED"]);
		const draftTile = await ask("/dashboards/tile", "member", {
			dashboardId: id,
			widgetId: "byStatus",
			draft: true,
		});
		expect(draftTile.status).toBe(403);
	});
});
