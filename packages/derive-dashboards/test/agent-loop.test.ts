import { beforeAll, describe, expect, it } from "vitest";
import { ask, count, ready } from "./draft-fixture";

beforeAll(() => ready);

/**
 * Everything a person does in the UI, done by an agent through the HTTP API alone: find the
 * fields, make a dashboard, build and arrange it, step back an edit, review, publish, read its
 * tiles, look through history and restore. No step needs the React package.
 */
describe("an agent, through the API alone", () => {
	it("builds, reviews, publishes, reads and restores a dashboard", async () => {
		const schemas = (await ask("/meta/schemas", "agent")).body;
		expect(Object.keys(schemas).toSorted()).toEqual([
			"bodies",
			"command",
			"display",
			"picks",
			"query",
		]);
		const made = await ask("/dashboards/new", "agent", {
			title: "Weekly ops",
			requestId: "loop-1",
		});
		const id = String(made.body.dashboardId);
		const step = async (revision: number, commands: unknown[]) =>
			(
				await ask("/dashboards/draft/apply", "agent", {
					dashboardId: id,
					expectedRevision: revision,
					commands,
				})
			).body.draft;
		await step(0, [
			{
				commandId: "l1",
				type: "widget.add",
				tab: "main",
				id: "tasks",
				widget: count,
				at: { x: 0, y: 0, w: 3, h: 2 },
			},
			{ commandId: "l2", type: "tab.add", id: "detail", title: "Detail" },
		]);
		await step(1, [{ commandId: "l3", type: "tab.update", id: "main", title: "Summary" }]);
		const back = await ask("/dashboards/draft/undo", "agent", {
			dashboardId: id,
			expectedRevision: 2,
		});
		expect(back.body.draft?.doc.tabs.map((t) => t.title)).toEqual(["Overview", "Detail"]);
		const preview = await ask("/dashboards/draft/preview", "agent", { dashboardId: id });
		expect(preview.body.changes?.map((c) => c.kind)).toEqual(["tab.added", "widget.added"]);
		const v1 = await ask("/dashboards/draft/publish", "agent", {
			dashboardId: id,
			expectedRevision: 3,
			requestId: "loop-p1",
			head: preview.body.head,
		});
		expect(v1.body).toMatchObject({ version: 1 });
		const tile = await ask("/dashboards/tile", "member", { dashboardId: id, widgetId: "tasks" });
		expect(tile.status).toBe(200);
		await ask("/dashboards/draft/start", "agent", { dashboardId: id });
		await step(0, [{ commandId: "l4", type: "tab.remove", id: "detail" }]);
		await ask("/dashboards/draft/publish", "agent", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "loop-p2",
			head: 1,
		});
		const history = await ask("/dashboards/versions", "agent", { dashboardId: id });
		expect(history.body.versions?.map((v) => v.version)).toEqual([2, 1]);
		const old = await ask("/dashboards/version", "agent", { dashboardId: id, version: 1 });
		expect(old.body.document?.tabs.map((t) => t.id)).toEqual(["main", "detail"]);
		const restored = await ask("/dashboards/restore", "agent", {
			dashboardId: id,
			version: 1,
			requestId: "loop-r",
		});
		expect(restored.body).toMatchObject({ version: 3 });
	});
});
