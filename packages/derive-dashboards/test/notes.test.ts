import { describe, expect, it } from "vitest";
import { deriveDashboards, memoryNotes, notes } from "../src/index";
import { call, fixtureOptions } from "./fixture";

/**
 * The notes plugin: optional, one read per dashboard, a note per tile and place, an agent's notes
 * marked as an agent's, a stale save refused, a removed note answered for Undo, each tenant's
 * notes its own.
 */
const DASHBOARD = "default:tasks";
const day = { point: { grain: "day", bucket: "2026-11-03" } } as const;

function notedDash(write?: "view" | "edit") {
	const store = memoryNotes({ now: () => new Date("2026-11-20T10:00:00Z") });
	const { options } = fixtureOptions();
	const dash = deriveDashboards({
		...options,
		// The member may view a dashboard and not edit it.
		access: {
			can: (viewer, verb, resource) =>
				viewer.id !== "u2" || verb === "view" ? options.access.can(viewer, verb, resource) : false,
		},
		plugins: [notes({ store, ...(write === undefined ? {} : { write }) })],
	});
	return { handler: dash.handler };
}

const save = (h: { handler: (r: Request) => Promise<Response> }, viewer: string, body: object) =>
	call("/notes/save", viewer, { dashboardId: DASHBOARD, widgetId: "byStatus", ...body }, h);

describe("the notes plugin", () => {
	it("is not there unless the host adds it", async () => {
		const answer = await call("/notes/list", "admin", { dashboardId: DASHBOARD });
		expect(answer.status).toBe(404);
	});

	it("keeps one note per place, read in one call by anyone who can view", async () => {
		const h = notedDash();
		expect((await save(h, "member", { at: day, text: "App outage" })).status).toBe(200);
		await save(h, "member", { at: day, text: "App outage, fixed at 14:00" });
		await save(h, "admin", { at: { tile: true }, text: "Counts exclude spam" });
		const listed = await call("/notes/list", "member", { dashboardId: DASHBOARD }, h);
		expect(listed.body).toMatchObject({
			notes: [
				{ at: day, text: "App outage, fixed at 14:00", author: { id: "u2", kind: "user" } },
				{ at: { tile: true }, text: "Counts exclude spam" },
			],
		});
	});

	it("marks a note an agent wrote as the agent's, for the person it acts for", async () => {
		const h = notedDash();
		const saved = await save(h, "agent", { at: day, text: "Spike: a release on Nov 3" });
		expect(saved.body).toMatchObject({
			note: { author: { id: "research-bot", kind: "agent", for: "u1" } },
		});
	});

	it("refuses a save over a note someone changed since it was read", async () => {
		const h = notedDash();
		await save(h, "member", { at: day, text: "First" });
		const stale = await save(h, "admin", {
			at: day,
			text: "Second",
			expectedUpdatedAt: "2026-01-01T00:00:00.000Z",
		});
		expect(stale).toMatchObject({ status: 409, body: { error: { code: "NOTE_CONFLICT" } } });
	});

	it("writes a note the writer saw none of only where there is still none", async () => {
		const h = notedDash();
		expect(
			(await save(h, "member", { at: day, text: "Mine", expectedUpdatedAt: null })).status,
		).toBe(200);
		const second = await save(h, "admin", { at: day, text: "Theirs", expectedUpdatedAt: null });
		expect(second).toMatchObject({ status: 409, body: { error: { code: "NOTE_CONFLICT" } } });
	});

	it("keeps a note on a span of whole days, given as days", async () => {
		const h = notedDash();
		const at = { range: { from: "2026-11-03", to: "2026-11-06" } };
		expect((await save(h, "member", { at, text: "Release week" })).status).toBe(200);
		const mixed = { range: { from: "2026-11-03", to: "2026-11-06T00:00:00Z" } };
		expect((await save(h, "member", { at: mixed, text: "Mixed" })).status).toBe(400);
	});

	it("takes away only the note the writer saw", async () => {
		const h = notedDash();
		await save(h, "member", { at: day, text: "Newer" });
		const place = { dashboardId: DASHBOARD, widgetId: "byStatus", at: day };
		const stale = await call(
			"/notes/delete",
			"admin",
			{ ...place, expectedUpdatedAt: "2026-01-01T00:00:00.000Z" },
			h,
		);
		expect(stale).toMatchObject({ status: 409, body: { error: { code: "NOTE_CONFLICT" } } });
		const listed = await call("/notes/list", "member", { dashboardId: DASHBOARD }, h);
		expect(listed.body).toMatchObject({ notes: [{ text: "Newer" }] });
	});

	it("answers a removed note, so a client can put it back", async () => {
		const h = notedDash();
		await save(h, "member", { at: day, text: "Keep me" });
		const removed = await call(
			"/notes/delete",
			"member",
			{ dashboardId: DASHBOARD, widgetId: "byStatus", at: day },
			h,
		);
		expect(removed.body).toMatchObject({ removed: { text: "Keep me" } });
		const listed = await call("/notes/list", "member", { dashboardId: DASHBOARD }, h);
		expect(listed.body).toEqual({ notes: [] });
	});

	it("keeps each tenant's notes its own", async () => {
		const h = notedDash();
		await save(h, "admin", { at: day, text: "Only for org a" });
		const other = await call("/notes/list", "other", { dashboardId: DASHBOARD }, h);
		expect(other.body).toEqual({ notes: [] });
	});

	it("keeps writing to editors when the host asks", async () => {
		const h = notedDash("edit");
		expect((await save(h, "member", { at: day, text: "No" })).status).toBe(403);
		expect((await save(h, "admin", { at: day, text: "Yes" })).status).toBe(200);
	});

	it("refuses a range that ends before it starts, and an empty note", async () => {
		const h = notedDash();
		const backwards = { range: { from: "2026-11-05T00:00:00Z", to: "2026-11-01T00:00:00Z" } };
		expect((await save(h, "admin", { at: backwards, text: "x" })).status).toBe(400);
		expect((await save(h, "admin", { at: day, text: "   " })).status).toBe(400);
	});
});
