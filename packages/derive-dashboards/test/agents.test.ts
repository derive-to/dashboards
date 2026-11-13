import { beforeAll, describe, expect, it } from "vitest";
import { add, ask, idOf, published, ready, widgetIds } from "./draft-fixture";

beforeAll(() => ready);

const codeOf = (r: { status: number; body: { error?: { code: string } } }) => [
	r.status,
	r.body.error?.code,
];

describe("agents", () => {
	it("draft as themselves, never publish, and wait for the person they act for", async () => {
		const id = await published("Agent", 1);
		await ask("/dashboards/draft/start", "agent", { dashboardId: id });
		await ask("/dashboards/draft/apply", "agent", {
			dashboardId: id,
			baseRevision: 0,
			commands: [add("g-a", "proposed")],
		});
		const own = await ask("/dashboards/draft/publish", "agent", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "g-p0",
			head: 1,
		});
		expect(codeOf(own)).toEqual([403, "FORBIDDEN"]);
		expect((await ask("/dashboards/proposals", "narrow", {})).body.proposals).toEqual([]);
		const listed = await ask("/dashboards/proposals", "admin", { dashboardId: id });
		expect(listed.body.proposals).toEqual([
			expect.objectContaining({
				dashboardId: id,
				agent: { id: "research-bot", kind: "agent", for: "u1" },
				changes: [expect.objectContaining({ kind: "widget.added", widget: "proposed" })],
			}),
		]);
		const adopted = await ask("/dashboards/proposals/adopt", "admin", {
			dashboardId: id,
			agentId: "research-bot",
			revision: 1,
		});
		expect(adopted.body).toMatchObject({
			proposedBy: { id: "research-bot", kind: "agent" },
			steps: 1,
		});
		expect((await ask("/dashboards/proposals", "admin", {})).body.proposals).toEqual([]);
		await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: adopted.body.revision,
			requestId: "g-p1",
			head: 1,
		});
		const history = await ask("/dashboards/versions", "admin", { dashboardId: id });
		expect(history.body.versions?.[0]).toMatchObject({
			version: 2,
			author: { id: "u1", kind: "user" },
			proposedBy: { id: "research-bot", kind: "agent" },
		});
		expect(
			(await ask("/dashboards/versions", "member", { dashboardId: id })).body.versions?.[0],
		).not.toHaveProperty("proposedBy");
	});

	it("can have a proposal declined, and cannot restore", async () => {
		const id = await published("Declined", 2);
		await ask("/dashboards/draft/start", "agent", { dashboardId: id });
		await ask("/dashboards/draft/apply", "agent", {
			dashboardId: id,
			baseRevision: 0,
			commands: [add("x-a", "nope")],
		});
		const restore = await ask("/dashboards/restore", "agent", {
			dashboardId: id,
			version: 1,
			requestId: "x-r",
		});
		expect(codeOf(restore)).toEqual([403, "FORBIDDEN"]);
		const declined = await ask("/dashboards/proposals/decline", "admin", {
			dashboardId: id,
			agentId: "research-bot",
		});
		expect(declined.body).toEqual({ declined: true });
		expect(
			(await ask("/dashboards/proposals", "admin", { dashboardId: id })).body.proposals,
		).toEqual([]);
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
