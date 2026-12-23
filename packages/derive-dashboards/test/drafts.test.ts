import { beforeAll, describe, expect, it } from "vitest";
import {
	add,
	ask,
	count,
	idOf,
	published as publishedWith,
	ready,
	widgetIds,
} from "./draft-fixture";

beforeAll(() => ready);

describe("editing a dashboard as a draft", () => {
	it("edits a built-in: viewers see the built-in until the draft is published", async () => {
		const start = await ask("/dashboards/draft/start", "admin", { dashboardId: "default:tasks" });
		expect(start.body).toMatchObject({ revision: 0, baseVersion: 0, generation: 1 });
		const applied = await ask("/dashboards/draft/apply", "admin", {
			dashboardId: "default:tasks",
			expectedRevision: 0,
			commands: [add("c1", "total")],
		});
		expect(applied.body.draft?.doc.widgets).toHaveProperty("total");
		const seen = await ask("/dashboards/get", "member", { dashboardId: "default:tasks" });
		expect(seen.body).toMatchObject({
			version: 0,
			can: { edit: false, manage: false },
		});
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
			head: 0,
		});
		expect(published.body).toMatchObject({ version: 1 });
		const after = await ask("/dashboards/get", "member", { dashboardId: "default:tasks" });
		expect(after.body).toMatchObject({ version: 1 });
		expect(after.body.document?.widgets).toHaveProperty("total");
	});

	it("opens a draft with no edit in it on the version published since", async () => {
		const id = await publishedWith("Since", 1);
		await ask("/dashboards/draft/start", "narrow", { dashboardId: id });
		await ask("/dashboards/draft/start", "admin", { dashboardId: id });
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add("since-2", "since")],
		});
		await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "since-2",
			head: 1,
		});
		const again = await ask("/dashboards/draft/start", "narrow", { dashboardId: id });
		expect(again.body).toMatchObject({ baseVersion: 2, generation: 1, revision: 1 });
		expect(again.body.doc?.widgets).toHaveProperty("since");
	});

	it("replays a second editor's changes on a newer version, and refuses one that no longer applies", async () => {
		const id = "default:tasks";
		await ask("/dashboards/draft/start", "admin", { dashboardId: id });
		await ask("/dashboards/draft/start", "narrow", { dashboardId: id });
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add("a1", "a")],
		});
		await ask("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add("b1", "b")],
		});
		expect(
			(
				await ask("/dashboards/draft/publish", "admin", {
					dashboardId: id,
					expectedRevision: 1,
					requestId: "p2",
					head: 1,
				})
			).body,
		).toMatchObject({ version: 2 });
		const second = await ask("/dashboards/draft/publish", "narrow", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "p3",
			head: 2,
		});
		expect(second.body).toMatchObject({ version: 3, replayedOn: 2 });
		const final = await ask("/dashboards/get", "member", { dashboardId: id });
		expect(widgetIds(final.body)).toEqual(["a", "b", "byStatus", "total"]);

		await ask("/dashboards/draft/start", "admin", { dashboardId: id });
		await ask("/dashboards/draft/start", "narrow", { dashboardId: id });
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [{ commandId: "r1", type: "widget.remove", id: "a" }],
		});
		await ask("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [{ commandId: "u1", type: "widget.update", id: "a", title: "Renamed" }],
		});
		await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "p4",
			head: 3,
		});
		const refused = await ask("/dashboards/draft/publish", "narrow", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "p5",
			head: 4,
		});
		expect([refused.status, refused.body.error?.code]).toEqual([409, "REPLAY_REFUSED"]);
	});

	it("applies a retried command once, refuses a reused id, and returns the same version for a retried publish", async () => {
		const made = await ask("/dashboards/new", "admin", { title: "Weekly" });
		const id = idOf(made.body);
		const once = { dashboardId: id, expectedRevision: 0, commands: [add("k1", "k")] };
		expect((await ask("/dashboards/draft/apply", "admin", once)).body.draft?.revision).toBe(1);
		const again = await ask("/dashboards/draft/apply", "admin", { ...once, expectedRevision: 1 });
		expect(again.body).toMatchObject({ acknowledged: ["k1"], draft: { revision: 1 } });
		const reused = await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			commands: [add("k1", "other")],
		});
		expect(reused.body.error?.code).toBe("DUPLICATE_COMMAND_ID");
		const stale = await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add("k2", "z")],
		});
		expect(stale.body.error?.code).toBe("DRAFT_CONFLICT");
		const publish = { dashboardId: id, expectedRevision: 1, requestId: "w1", head: 0 };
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
		expect((await ask("/dashboards/draft/start", "member", { dashboardId: id })).status).toBe(403);
		await ask("/dashboards/draft/start", "narrow", { dashboardId: id });
		const byStatus = {
			...count,
			queries: {
				main: { ...count.queries["main"], dimensions: [{ id: "s", member: "task.status" }] },
			},
		};
		const hidden = await ask("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [{ ...add("h1", "h"), widget: byStatus }],
		});
		expect([hidden.status, hidden.body.error?.code]).toEqual([403, "FORBIDDEN"]);
		const lock = await ask("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [{ commandId: "l1", type: "lock.remove", id: "x" }],
		});
		expect([lock.status, lock.body.error?.code]).toEqual([403, "FORBIDDEN"]);
		const odd = await ask("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [{ commandId: "o1", type: "widget.explode" }],
		});
		expect([odd.status, odd.body.error?.code]).toEqual([400, "BODY_INVALID"]);
		const draftTile = await ask("/dashboards/tile", "member", {
			dashboardId: id,
			widgetId: "byStatus",
			draft: true,
		});
		expect(draftTile.status).toBe(403);
	});
});

describe("a draft's changes", () => {
	it("marks a tile that moved only to make room as shifted, and one an edit moved as not", async () => {
		const id = await publishedWith("Shift", 2);
		await ask("/dashboards/draft/start", "admin", { dashboardId: id });
		const removed = await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [{ commandId: "sh-r", type: "widget.remove", id: "w1" }],
		});
		// Changes list the widgets in reading order, then the removed ones.
		expect(removed.body.draft?.changes).toEqual([
			expect.objectContaining({ kind: "widget.moved", widget: "w2", shifted: true }),
			expect.objectContaining({ kind: "widget.removed", widget: "w1" }),
		]);
		const moved = await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			commands: [
				{
					commandId: "sh-m",
					type: "widget.move",
					id: "w2",
					tab: "main",
					at: { x: 6, y: 0, w: 3, h: 2 },
				},
			],
		});
		expect(moved.body.draft?.changes).toContainEqual(
			expect.not.objectContaining({ shifted: true }),
		);
		expect(moved.body.draft?.changes).not.toContainEqual(
			expect.objectContaining({ widget: "w2", shifted: true }),
		);
	});
});
