import { beforeAll, describe, expect, it } from "vitest";
import { add, ask, idOf, published, ready, widgetIds } from "./draft-fixture";

beforeAll(() => ready);

const codeOf = (r: { status: number; body: { error?: { code: string } } }) => [
	r.status,
	r.body.error?.code,
];

describe("agents", () => {
	it("edit and publish as themselves, and history names them as agents", async () => {
		const id = await published("Agent", 1);
		const draft = (await ask("/dashboards/draft/start", "agent", { dashboardId: id })).body;
		expect(draft.authorId).toBe("research-bot");
		await ask("/dashboards/draft/apply", "agent", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add("g-a", "added")],
		});
		const done = await ask("/dashboards/draft/publish", "agent", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "g-p",
			head: 1,
		});
		expect(done.body).toMatchObject({ version: 2 });
		expect(widgetIds((await ask("/dashboards/get", "member", { dashboardId: id })).body)).toEqual([
			"added",
			"w1",
		]);
		const history = await ask("/dashboards/versions", "admin", { dashboardId: id });
		expect(history.body.versions?.[0]).toMatchObject({
			version: 2,
			author: { id: "research-bot", kind: "agent" },
		});
	});

	it("restore, and keep their work for each person they act for apart", async () => {
		const id = await published("AgentRestore", 2);
		const back = await ask("/dashboards/restore", "agent", {
			dashboardId: id,
			version: 1,
			requestId: "x-r",
		});
		expect(back.body).toMatchObject({ version: 3 });
		await ask("/dashboards/draft/start", "agent", { dashboardId: id });
		await ask("/dashboards/draft/apply", "agent", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add("tp-1", "forAda")],
		});
		const other = (await ask("/dashboards/draft/start", "agentForNarrow", { dashboardId: id }))
			.body;
		expect(other.changes).toEqual([]);
	});
});

describe("earlier versions", () => {
	it("preview in place for editors, and copy into a new dashboard", async () => {
		const id = await published("Old", 2);
		const v1 = await ask("/dashboards/version", "admin", { dashboardId: id, version: 1 });
		expect(widgetIds(v1.body)).toEqual(["w1"]);
		const viewer = await ask("/dashboards/version", "member", { dashboardId: id, version: 1 });
		expect(codeOf(viewer)).toEqual([403, "FORBIDDEN"]);
		const tile = await ask("/dashboards/tile", "admin", { dashboardId: id, widgetId: "w1", at: 1 });
		expect(tile.status).toBe(200);
		const gone = await ask("/dashboards/tile", "admin", { dashboardId: id, widgetId: "w2", at: 1 });
		// Version 1 has no w2: its tile is refused, never run against the current version.
		expect(codeOf(gone)).toEqual([400, "TILE_UNKNOWN"]);
		const copy = await ask("/dashboards/new", "admin", {
			title: "Copy of Old",
			from: { dashboardId: id, version: 1 },
		});
		expect(copy.body.doc?.meta.title).toBe("Copy of Old");
		const made = await ask("/dashboards/get", "admin", { dashboardId: idOf(copy.body) });
		expect(widgetIds(made.body)).toEqual(["w1"]);
		expect(idOf(copy.body)).not.toBe(id);
	});
});
