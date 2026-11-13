import { beforeAll, describe, expect, it } from "vitest";
import { add, ask, published, ready } from "./draft-fixture";

beforeAll(() => ready);

const rename = (commandId: string, id: string, title: string) => ({
	commandId,
	type: "widget.update",
	id,
	title,
});
const codeOf = (r: { status: number; body: { error?: { code: string } } }) => [
	r.status,
	r.body.error?.code,
];

describe("undo", () => {
	it("steps back one edit at a time to where the draft started, and hands each edit back for redo", async () => {
		const id = await published("Undo", 1);
		await ask("/dashboards/draft/start", "admin", { dashboardId: id });
		const one = await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add("u-a", "ua")],
		});
		expect(one.body.draft).toMatchObject({ steps: 1 });
		expect(one.body.draft?.changes).toEqual([
			expect.objectContaining({ kind: "widget.added", widget: "ua" }),
		]);
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			commands: [rename("u-r", "w1", "Renamed"), rename("u-r2", "ua", "Also")],
		});
		const back = await ask("/dashboards/draft/undo", "admin", {
			dashboardId: id,
			expectedRevision: 2,
		});
		// Both commands of the second edit come back, in order; the draft is as after the first.
		expect(back.body.undone).toEqual([
			{ type: "widget.update", id: "w1", title: "Renamed" },
			{ type: "widget.update", id: "ua", title: "Also" },
		]);
		expect(back.body.draft).toMatchObject({ revision: 3, steps: 1 });
		expect(back.body.draft?.doc).toEqual(one.body.draft?.doc);
		const start = await ask("/dashboards/draft/undo", "admin", {
			dashboardId: id,
			expectedRevision: 3,
		});
		expect(start.body.draft).toMatchObject({ steps: 0, changes: [] });
		const none = await ask("/dashboards/draft/undo", "admin", {
			dashboardId: id,
			expectedRevision: 4,
		});
		expect(codeOf(none)).toEqual([409, "NOTHING_TO_UNDO"]);
	});
});

describe("review before publish", () => {
	it("shows a draft on top of a newer version, and publishes exactly what it showed", async () => {
		const id = await published("Merge", 1);
		await ask("/dashboards/draft/start", "admin", { dashboardId: id });
		await ask("/dashboards/draft/start", "narrow", { dashboardId: id });
		await ask("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add("m-n", "mine")],
		});
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add("m-a", "theirs")],
		});
		await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "m-p1",
			head: 1,
		});
		const preview = await ask("/dashboards/draft/preview", "narrow", { dashboardId: id });
		expect(preview.body).toMatchObject({ head: 2, base: 1, refused: [] });
		expect(preview.body.changes).toEqual([
			expect.objectContaining({ kind: "widget.added", widget: "mine" }),
		]);
		expect(preview.body.since).toEqual([
			expect.objectContaining({ kind: "widget.added", widget: "theirs" }),
		]);
		expect(preview.body.publishedBy?.author).toEqual({ id: "u1", kind: "user" });
		const tile = await ask("/dashboards/tile", "narrow", {
			dashboardId: id,
			widgetId: "theirs",
			merged: true,
		});
		expect(tile.status).toBe(200);
		const done = await ask("/dashboards/draft/publish", "narrow", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "m-p2",
			head: 2,
		});
		expect(done.body).toMatchObject({ version: 3, replayedOn: 2 });
		const live = await ask("/dashboards/get", "member", { dashboardId: id });
		expect(live.body.document).toEqual(preview.body.doc);
	});

	it("publishes nothing when another version came after the review", async () => {
		const id = await published("Moved", 1);
		await ask("/dashboards/draft/start", "narrow", { dashboardId: id });
		await ask("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add("h-n", "n")],
		});
		const reviewed = await ask("/dashboards/draft/preview", "narrow", { dashboardId: id });
		expect(reviewed.body.head).toBe(1);
		await ask("/dashboards/draft/start", "admin", { dashboardId: id });
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [add("h-a", "a")],
		});
		await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "h-p1",
			head: 1,
		});
		const late = await ask("/dashboards/draft/publish", "narrow", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "h-p2",
			head: 1,
		});
		expect(codeOf(late)).toEqual([409, "HEAD_MOVED"]);
		expect(
			(await ask("/dashboards/versions", "admin", { dashboardId: id })).body.versions,
		).toHaveLength(2);
	});

	it("names a change that no longer applies, then drops it or puts its widget back", async () => {
		const id = await published("Decide", 2);
		const setUp = async (who: string, commands: unknown[]) => {
			await ask("/dashboards/draft/start", who, { dashboardId: id });
			const draft = (await ask("/dashboards/draft/start", who, { dashboardId: id })).body;
			return ask("/dashboards/draft/apply", who, {
				dashboardId: id,
				expectedRevision: draft.revision,
				commands,
			});
		};
		await setUp("narrow", [rename("d-r", "w2", "Renamed")]);
		await setUp("admin", [{ commandId: "d-x", type: "widget.remove", id: "w2" }]);
		await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "d-p1",
			head: 2,
		});
		const preview = await ask("/dashboards/draft/preview", "narrow", { dashboardId: id });
		// Named as it was when the draft started, as "Since you started" names its removal.
		expect(preview.body.refused).toEqual([
			expect.objectContaining({
				commandId: "d-r",
				widget: { id: "w2", title: "Tasks" },
			}),
		]);
		expect(preview.body.refused?.[0]?.issue.code).toBe("WIDGET_UNKNOWN");
		const refused = await ask("/dashboards/draft/publish", "narrow", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "d-p2",
			head: 3,
		});
		expect(codeOf(refused)).toEqual([409, "REPLAY_REFUSED"]);
		const putBack = await ask("/dashboards/draft/rebase", "narrow", {
			dashboardId: id,
			expectedRevision: 1,
			head: 3,
			restore: ["w2"],
		});
		expect(putBack.body).toMatchObject({ baseVersion: 3, revision: 2 });
		expect(putBack.body.doc?.widgets["w2"]?.title).toBe("Renamed");
		const back = await ask("/dashboards/draft/undo", "narrow", {
			dashboardId: id,
			expectedRevision: 2,
		});
		// The put-back joined the first edit: undoing it goes back to version 3 as it is.
		expect(back.body.draft?.changes).toEqual([]);
		await ask("/dashboards/draft/apply", "narrow", {
			dashboardId: id,
			expectedRevision: 3,
			commands: [rename("d-r2", "w1", "Kept")],
		});
		const dropped = await ask("/dashboards/draft/rebase", "narrow", {
			dashboardId: id,
			expectedRevision: 4,
			head: 3,
			drop: ["d-r2"],
		});
		expect(dropped.body.changes).toEqual([]);
	});
});
