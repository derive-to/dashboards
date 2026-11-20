import type { StoredQuery, Widget } from "@derive-to/dashboards-core";
import { beforeAll, describe, expect, it } from "vitest";
import { ask, idOf, ready } from "./draft-fixture";

beforeAll(() => ready);

const main: StoredQuery = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "n", measure: "task.count" }],
};

/**
 * A plugin's widget: its own kind, a second query, and settings of its own. Those live in
 * `display`, the renderer's options, which the document keeps as they are; a key the widget's
 * shape does not have is refused, so a typo is never stored and silently ignored.
 */
const funnel: Widget = {
	kind: "funnel",
	title: "Steps",
	queries: { main, compare: { ...main, measures: [{ id: "n2", measure: "task.count" }] } },
	display: { colors: { Steps: "#7c3aed" }, stages: ["open", "done"] },
};

describe("a custom widget through edit, review and publish", () => {
	it("keeps its kind, display, other queries and own settings when the builder saves it", async () => {
		const dashboardId = idOf((await ask("/dashboards/new", "admin", { title: "Funnels" })).body);
		await ask("/dashboards/draft/start", "admin", { dashboardId });
		const at = { x: 0, y: 0, w: 6, h: 3 };
		const add = { commandId: "a1", type: "widget.add", tab: "main", id: "f", widget: funnel, at };
		const stray = { ...add, commandId: "a0", widget: { ...funnel, plugin: { stages: [] } } };
		const refused = await ask("/dashboards/draft/apply", "admin", {
			dashboardId,
			expectedRevision: 0,
			commands: [stray],
		});
		expect(refused.status).toBe(400);
		expect(refused.body.error?.message).toContain('Unknown key "plugin"');
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId,
			expectedRevision: 0,
			commands: [add],
		});
		// What the builder sends on Save after a title change: an update, and the main query.
		const update = { commandId: "u1", type: "widget.update", id: "f", title: "Steps, now" };
		const setQuery = {
			commandId: "q1",
			type: "widget.setQuery",
			id: "f",
			name: "main",
			query: main,
		};
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId,
			expectedRevision: 1,
			commands: [{ ...update, kind: "funnel", display: funnel.display }, setQuery],
		});
		const review = await ask("/dashboards/draft/preview", "admin", { dashboardId });
		expect(review.status).toBe(200);
		const published = await ask("/dashboards/draft/publish", "admin", {
			dashboardId,
			expectedRevision: 2,
			requestId: "p1",
			head: 0,
		});
		expect(published.body).toMatchObject({ version: 1 });
		const seen = await ask("/dashboards/get", "admin", { dashboardId });
		expect(seen.body.document?.widgets["f"]).toEqual({ ...funnel, title: "Steps, now" });
	});
});
