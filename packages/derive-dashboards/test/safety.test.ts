import { beforeAll, describe, expect, it } from "vitest";
import { add, ask, idOf, published, ready, widgetIds } from "./draft-fixture";

beforeAll(() => ready);

/** Cases the M2 audit found: each was a way round a check, or an edit landing in the wrong place. */

const codeOf = (r: { status: number; body: { error?: { code: string } } }) => [
	r.status,
	r.body.error?.code,
];
/** A widget that reads task.status, which the narrow admin may not read. */
const byStatus = (commandId: string, id: string) => ({
	...add(commandId, id),
	widget: {
		kind: "table",
		title: "By status",
		queries: {
			main: {
				kind: "aggregate",
				source: "task",
				measures: [{ id: "n", measure: "task.count" }],
				dimensions: [{ id: "d", member: "task.status" }],
			},
		},
	},
});
const lock = {
	commandId: "lk",
	type: "lock.set",
	entry: {
		id: "only-open",
		on: "task",
		filter: { id: "f", member: "task.status", op: "equals", values: ["open"] },
	},
};
/** Opens a draft for `who` and applies `commands` as one edit. */
async function edit(who: string, id: string, commands: unknown[]) {
	const draft = (await ask("/dashboards/draft/start", who, { dashboardId: id })).body;
	return ask("/dashboards/draft/apply", who, {
		dashboardId: id,
		expectedRevision: draft.revision,
		commands,
	});
}
async function publishAs(who: string, id: string, requestId: string) {
	const draft = (await ask("/dashboards/draft/start", who, { dashboardId: id })).body;
	const head = (await ask("/dashboards/draft/preview", who, { dashboardId: id })).body.head;
	return ask("/dashboards/draft/publish", who, {
		dashboardId: id,
		expectedRevision: draft.revision,
		requestId,
		head,
	});
}

describe("putting a widget back", () => {
	it("checks every query in it against the editor", async () => {
		const id = await published("PutBack", 1);
		await edit("admin", id, [byStatus("pb-s", "s")]);
		await publishAs("admin", id, "pb-p1");
		await edit("narrow", id, [
			{ commandId: "pb-r", type: "widget.update", id: "s", title: "Mine" },
		]);
		await edit("admin", id, [{ commandId: "pb-x", type: "widget.remove", id: "s" }]);
		await publishAs("admin", id, "pb-p2");
		const draft = (await ask("/dashboards/draft/start", "narrow", { dashboardId: id })).body;
		const back = await ask("/dashboards/draft/rebase", "narrow", {
			dashboardId: id,
			expectedRevision: draft.revision,
			head: 3,
			restore: ["s"],
		});
		expect(codeOf(back)).toEqual([403, "FORBIDDEN"]);
	});

	it("only puts back a widget the editor's draft has", async () => {
		const id = await published("NotMine", 1);
		await edit("narrow", id, [{ commandId: "nm-x", type: "widget.remove", id: "w1" }]);
		await edit("admin", id, [{ commandId: "nm-a", type: "widget.remove", id: "w1" }]);
		await publishAs("admin", id, "nm-p1");
		const draft = (await ask("/dashboards/draft/start", "narrow", { dashboardId: id })).body;
		const back = await ask("/dashboards/draft/rebase", "narrow", {
			dashboardId: id,
			expectedRevision: draft.revision,
			head: 2,
			restore: ["w1"],
		});
		expect(codeOf(back)).toEqual([400, "EDIT_REFUSED"]);
	});
});

describe("a change over someone else's", () => {
	it("is named when the person's edit touches a widget another changed since they started", async () => {
		const id = await published("Overlap", 1);
		await edit("narrow", id, [{ commandId: "ov-x", type: "widget.remove", id: "w1" }]);
		await edit("agent", id, [
			{ commandId: "ov-r", type: "widget.update", id: "w1", title: "Agent's" },
		]);
		await publishAs("agent", id, "ov-p");
		const preview = await ask("/dashboards/draft/preview", "narrow", { dashboardId: id });
		expect(preview.body.overlaps).toEqual([
			{ commandId: "ov-x", widget: { id: "w1", title: "Agent's" }, parts: ["removed"] },
		]);
		expect(preview.body.refused).toEqual([]);
	});

	it("refuses to drop a change the draft does not have, so a typo is not ignored", async () => {
		const id = await published("Typo", 1);
		await edit("narrow", id, [
			{ commandId: "ty-x", type: "widget.update", id: "w1", title: "Mine" },
		]);
		await edit("agent", id, [
			{ commandId: "ty-r", type: "widget.update", id: "w1", title: "Agent's" },
		]);
		await publishAs("agent", id, "ty-p");
		const draft = (await ask("/dashboards/draft/start", "narrow", { dashboardId: id })).body;
		const typo = await ask("/dashboards/draft/rebase", "narrow", {
			dashboardId: id,
			expectedRevision: draft.revision,
			head: 2,
			drop: ["ty-y"],
		});
		expect(codeOf(typo)).toEqual([400, "EDIT_REFUSED"]);
	});

	it("is named only for the part both changed: a title over a title, not a display over a title", async () => {
		const id = await published("Parts", 1);
		await edit("narrow", id, [
			{ commandId: "pa-t", type: "widget.update", id: "w1", title: "Mine" },
			{ commandId: "pa-d", type: "widget.update", id: "w1", display: { colour: "red" } },
		]);
		await edit("agent", id, [
			{ commandId: "pa-r", type: "widget.update", id: "w1", title: "Agent's" },
		]);
		await publishAs("agent", id, "pa-p");
		const preview = await ask("/dashboards/draft/preview", "narrow", { dashboardId: id });
		expect(preview.body.overlaps).toEqual([
			{ commandId: "pa-t", widget: { id: "w1", title: "Agent's" }, parts: ["title"] },
		]);
	});

	it("names a widget someone put on a tab the person removed, and keeps both when the removal is dropped", async () => {
		const id = await published("TabGone", 1);
		await edit("admin", id, [{ commandId: "tg-t", type: "tab.add", id: "later", title: "Later" }]);
		await publishAs("admin", id, "tg-p1");
		await edit("narrow", id, [{ commandId: "tg-x", type: "tab.remove", id: "later" }]);
		await edit("agent", id, [{ ...add("tg-a", "w9"), tab: "later" }]);
		await publishAs("agent", id, "tg-p2");
		const { body } = await ask("/dashboards/draft/preview", "narrow", { dashboardId: id });
		expect(body.overlaps).toEqual([
			{ commandId: "tg-x", widget: { id: "w9", title: "Tasks" }, parts: ["removed"] },
		]);
		const draft = (await ask("/dashboards/draft/start", "narrow", { dashboardId: id })).body;
		await ask("/dashboards/draft/rebase", "narrow", {
			dashboardId: id,
			expectedRevision: draft.revision,
			head: 3,
			drop: ["tg-x"],
		});
		const kept = await ask("/dashboards/draft/preview", "narrow", { dashboardId: id });
		expect(kept.body.overlaps).toEqual([]);
		expect(kept.body.doc).toMatchObject({ widgets: { w9: { title: "Tasks" } } });
	});

	it("stays named after a decision moves the draft onto the newer version, read fresh as after a reload", async () => {
		const id = await published("Kept", 1);
		await edit("narrow", id, [
			{ commandId: "ke-t", type: "widget.update", id: "w1", title: "Mine" },
			add("ke-a", "w9"),
		]);
		await edit("agent", id, [
			{ commandId: "ke-r", type: "widget.update", id: "w1", title: "Agent's" },
		]);
		await publishAs("agent", id, "ke-p");
		const draft = (await ask("/dashboards/draft/start", "narrow", { dashboardId: id })).body;
		// Dropping the other change moves the draft onto version 2.
		const moved = await ask("/dashboards/draft/rebase", "narrow", {
			dashboardId: id,
			expectedRevision: draft.revision,
			head: 2,
			drop: ["ke-a"],
		});
		expect(moved.body.baseVersion).toBe(2);
		const preview = await ask("/dashboards/draft/preview", "narrow", { dashboardId: id });
		expect((preview.body as { base?: number }).base).toBe(2);
		expect(preview.body.overlaps).toEqual([
			{ commandId: "ke-t", widget: { id: "w1", title: "Agent's" }, parts: ["title"] },
		]);
		expect(preview.body.publishedBy?.author).toEqual({ id: "research-bot", kind: "agent" });
		// And after someone publishes something else on top of that.
		await edit("agent", id, [add("ke-b", "w8")]);
		await publishAs("agent", id, "ke-p2");
		const later = await ask("/dashboards/draft/preview", "narrow", { dashboardId: id });
		expect(later.body.overlaps).toEqual(preview.body.overlaps);
	});
});

describe("an earlier version", () => {
	it("is read by one rule: edit, and manage when its lock differs, for a preview, its tiles or a copy", async () => {
		const id = await published("Looser", 1);
		await edit("admin", id, [lock]);
		await publishAs("admin", id, "lo-p");
		const asks = [
			ask("/dashboards/version", "narrow", { dashboardId: id, version: 1 }),
			ask("/dashboards/tile", "narrow", { dashboardId: id, widgetId: "w1", at: 1 }),
			ask("/dashboards/new", "narrow", { title: "Copy", from: { dashboardId: id, version: 1 } }),
			ask("/dashboards/new", "member", { title: "Copy", from: { dashboardId: id, version: 2 } }),
		];
		const answers = await Promise.all(asks);
		expect(answers.map((a) => codeOf(a))).toEqual([
			[403, "FORBIDDEN"],
			[403, "FORBIDDEN"],
			[403, "FORBIDDEN"],
			[403, "FORBIDDEN"],
		]);
		expect(
			widgetIds((await ask("/dashboards/version", "admin", { dashboardId: id, version: 1 })).body),
		).toEqual(["w1"]);
	});

	it("copies only when the person may read every query in it", async () => {
		const id = await published("Unreadable", 1);
		await edit("admin", id, [byStatus("ur-s", "s")]);
		await publishAs("admin", id, "ur-p");
		const copy = await ask("/dashboards/new", "narrow", {
			title: "Copy",
			from: { dashboardId: id, version: 2 },
		});
		expect(codeOf(copy)).toEqual([403, "FORBIDDEN"]);
		expect(idOf(copy.body)).toBe("");
	});
});
