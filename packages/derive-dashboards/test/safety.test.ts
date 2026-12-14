import { beforeAll, describe, expect, it } from "vitest";
import { add, ask, count, idOf, published, ready, widgetIds } from "./draft-fixture";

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

	it("restores the original widget so Undo removes the second edit", async () => {
		const dashboardId = await published("Tasks", 1);
		await edit("narrow", dashboardId, [
			{ type: "widget.update", id: "w1", title: "Cover", commandId: "title" },
		]);
		await edit("narrow", dashboardId, [
			{
				type: "widget.setQuery",
				id: "w1",
				name: "main",
				query: {
					kind: "aggregate",
					source: "task",
					measures: [{ id: "actual", measure: "task.count" }],
				},
				commandId: "query",
			},
			{ type: "widget.update", id: "w1", display: { value: "actual" }, commandId: "show" },
		]);
		await edit("admin", dashboardId, [{ type: "widget.remove", id: "w1", commandId: "remove" }]);
		await publishAs("admin", dashboardId, "published");
		const moved = await ask("/dashboards/draft/rebase", "narrow", {
			dashboardId,
			head: 2,
			expectedRevision: 2,
			restore: ["w1"],
		});
		expect(moved.body.doc?.widgets.w1?.display).toEqual({ value: "actual" });
		const undone = await ask("/dashboards/draft/undo", "narrow", {
			dashboardId,
			expectedRevision: moved.body.revision,
		});
		expect(undone.body.draft?.doc.widgets.w1).toEqual({ ...count, title: "Cover" });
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
	it.each([
		{ action: "publish", extra: { head: 2, requestId: "rebased" }, version: 3 },
		{ action: "discard", extra: {}, version: 2 },
	])("ends a rebase's overlaps at $action", async ({ action, extra, version }) => {
		const dashboardId = await published("Dates", 1);
		const change = (who: string, from: string) =>
			edit(who, dashboardId, [
				{
					commandId: from,
					type: "widget.setQuery",
					id: "w1",
					name: "main",
					query: {
						...count.queries.main,
						time: { dimension: "task.createdAt", range: { from, to: "2026-04-01" } },
					},
				},
			]);
		const preview = async () =>
			(await ask("/dashboards/draft/preview", "narrow", { dashboardId })).body;
		await change("admin", "2026-01-01");
		await change("narrow", "2026-02-01");
		expect((await publishAs("admin", dashboardId, "first")).body.version).toBe(2);
		const moved = await ask("/dashboards/draft/rebase", "narrow", {
			dashboardId,
			head: 2,
			expectedRevision: 1,
		});
		expect(moved.body.baseVersion).toBe(2);
		expect(await preview()).toMatchObject({ base: 2, head: 2, overlaps: [{ parts: ["query"] }] });
		const done = await ask(`/dashboards/draft/${action}`, "narrow", {
			dashboardId,
			expectedRevision: moved.body.revision,
			...extra,
		});
		expect(done.status).toBe(200);
		expect((await change("narrow", "2026-03-01")).body.draft?.revision).toBe(1);
		const fresh = await preview();
		expect(fresh).toMatchObject({ base: version, head: version, since: [], overlaps: [] });
		expect(fresh.publishedBy).toBeUndefined();
	});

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

	it("reports every changed or added widget a tab removal would delete", async () => {
		const dashboardId = await published("Removed tab", 1);
		await edit("admin", dashboardId, [
			{ commandId: "tab", type: "tab.add", id: "more", title: "More" },
			add("stable", "unchanged"),
			{ ...add("outside", "other"), tab: "more" },
		]);
		await publishAs("admin", dashboardId, "with-tabs");
		await edit("narrow", dashboardId, [
			{ commandId: "rename", type: "widget.update", id: "other", title: "Jobs" },
			{ commandId: "remove", type: "tab.remove", id: "main" },
		]);
		await edit("admin", dashboardId, [
			{ commandId: "note", type: "widget.update", id: "w1", description: "March" },
			{ commandId: "other-note", type: "widget.update", id: "other", description: "April" },
			add("new", "w2"),
		]);
		await publishAs("admin", dashboardId, "more-tasks");
		const { body } = await ask("/dashboards/draft/preview", "narrow", { dashboardId });
		expect(body.overlaps).toEqual([
			{ commandId: "remove", widget: { id: "w1", title: "Tasks" }, parts: ["removed"] },
			{ commandId: "remove", widget: { id: "w2", title: "Tasks" }, parts: ["removed"] },
		]);
		const kept = await ask("/dashboards/draft/rebase", "narrow", {
			dashboardId,
			expectedRevision: body.revision,
			head: body.head,
			drop: ["remove"],
		});
		expect(kept.body.doc?.widgets).toMatchObject({
			w1: { description: "March" },
			w2: { title: "Tasks" },
			other: { title: "Jobs", description: "April" },
		});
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

	it("reports a competing rename even when the new head restores the original name", async () => {
		const dashboardId = await published("Restored title", 1);
		const rename = (who: string, title: string) =>
			edit(who, dashboardId, [{ type: "widget.update", id: "w1", commandId: title, title }]);
		await edit("narrow", dashboardId, [
			{ type: "widget.update", id: "w1", commandId: "local", description: "A note" },
		]);
		await rename("admin", "Jobs");
		await publishAs("admin", dashboardId, "jobs");
		expect(
			(
				await ask("/dashboards/draft/rebase", "narrow", {
					dashboardId,
					head: 2,
					expectedRevision: 1,
				})
			).status,
		).toBe(200);
		await rename("narrow", "Mine");
		await rename("admin", "Tasks");
		await publishAs("admin", dashboardId, "again");
		const { body } = await ask("/dashboards/draft/preview", "narrow", { dashboardId });
		expect(body.overlaps).toEqual([
			{ commandId: "Mine", widget: { id: "w1", title: "Tasks" }, parts: ["title"] },
		]);
		const review = await ask("/dashboards/draft/rebase", "narrow", {
			dashboardId,
			head: 3,
			expectedRevision: body.revision,
			drop: ["local"],
		});
		expect(review.status).toBe(200);
		const reopened = await ask("/dashboards/draft/preview", "narrow", { dashboardId });
		expect(reopened.body.overlaps).toEqual(body.overlaps);
		const kept = await ask("/dashboards/draft/rebase", "narrow", {
			dashboardId,
			head: 3,
			expectedRevision: review.body.revision,
			drop: ["Mine"],
		});
		expect(kept.status).toBe(200);
		expect(
			(await ask("/dashboards/draft/preview", "narrow", { dashboardId })).body.overlaps,
		).toEqual([]);
	});

	it.each([
		["agent", "admin"],
		["admin", "agent"],
	])("keeps the selected count when %s publishes first", async (first, second) => {
		const dashboardId = await published("Tasks", 1);
		const all = { id: "total", measure: "task.count" };
		const done = {
			id: "finished",
			measure: "task.count",
			filter: { id: "filter", member: "task.status", op: "equals", values: ["done"] },
		};
		const replace = (measures: object[]) => ({
			type: "widget.setQuery",
			id: "w1",
			name: "main",
			commandId: "replace",
			query: { kind: "aggregate", source: "task", measures },
		});
		await edit("admin", dashboardId, [replace([all, done])]);
		await publishAs("admin", dashboardId, "counts");
		const selection = {
			type: "widget.update",
			id: "w1",
			display: { value: "m2" },
			commandId: "select",
		};
		expect((await edit("agent", dashboardId, [selection])).status).toBe(200);
		expect((await edit("admin", dashboardId, [replace([done, all])])).status).toBe(200);
		await publishAs(first, dashboardId, "first");

		const preview = await ask("/dashboards/draft/preview", second, { dashboardId });
		expect(preview.body.refused).toEqual([]);
		expect(preview.body.doc?.widgets["w1"]?.display?.["value"]).toBe("finished");
		expect(
			(await ask("/dashboards/draft/rebase", second, { dashboardId, head: 3, expectedRevision: 1 }))
				.status,
		).toBe(200);
		expect((await publishAs(second, dashboardId, "second")).status).toBe(200);
		const saved = await ask("/dashboards/get", "admin", { dashboardId });
		expect(saved.body.document?.widgets["w1"]?.display?.["value"]).toBe("finished");
	});

	it.each([
		["agent", "admin", "replace"],
		["admin", "agent", "select"],
	])(
		"refuses a concurrent removal of a selected count when %s publishes first",
		async (first, second, commandId) => {
			const dashboardId = await published("Tasks", 1);
			await edit("agent", dashboardId, [
				{ type: "widget.update", id: "w1", display: { value: "m1" }, commandId: "select" },
			]);
			await edit("admin", dashboardId, [
				{
					type: "widget.setQuery",
					id: "w1",
					name: "main",
					commandId: "replace",
					query: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "different", measure: "task.count" }],
					},
				},
			]);
			await publishAs(first, dashboardId, "first");

			const { body } = await ask("/dashboards/draft/preview", second, { dashboardId });
			expect(body.refused).toMatchObject([
				{
					commandId,
					issue: { code: "DISPLAY_INVALID" },
				},
			]);
			expect(codeOf(await publishAs(second, dashboardId, "second"))).toEqual([
				409,
				"REPLAY_REFUSED",
			]);
			expect(
				codeOf(
					await ask("/dashboards/draft/rebase", second, {
						dashboardId,
						head: 2,
						expectedRevision: 1,
					}),
				),
			).toEqual([409, "REPLAY_REFUSED"]);
			expect(
				(
					await ask("/dashboards/draft/rebase", second, {
						dashboardId,
						head: 2,
						drop: body.refused?.map((item) => item.commandId),
						expectedRevision: 1,
					})
				).status,
			).toBe(200);
		},
	);

	it("refuses a replay that would redirect the selection exposed by Undo", async () => {
		const dashboardId = await published("Tasks", 1);
		const replace = (id: string) => ({
			type: "widget.setQuery",
			id: "w1",
			name: "main",
			commandId: "replace",
			query: {
				kind: "aggregate",
				source: "task",
				measures: [
					{ id: "n", measure: "task.count" },
					{ id, measure: "task.count" },
				],
			},
		});
		const choose = (value: string) => ({
			type: "widget.update",
			id: "w1",
			display: { value },
			commandId: value,
		});
		await edit("admin", dashboardId, [replace("m2")]);
		await publishAs("admin", dashboardId, "counts");
		await edit("agent", dashboardId, [choose("m2")]);
		await edit("agent", dashboardId, [choose("m1")]);
		await edit("admin", dashboardId, [replace("different")]);
		await publishAs("admin", dashboardId, "swap");
		const { body } = await ask("/dashboards/draft/preview", "agent", { dashboardId });
		expect(body.refused).toMatchObject([{ commandId: "m2", issue: { code: "DISPLAY_INVALID" } }]);
		const options = { dashboardId, head: 3, expectedRevision: 2 };
		expect(codeOf(await ask("/dashboards/draft/rebase", "agent", options))).toEqual([
			409,
			"REPLAY_REFUSED",
		]);
		const moved = await ask("/dashboards/draft/rebase", "agent", { ...options, drop: ["m2"] });
		expect(moved.body.doc?.widgets["w1"]?.display).toEqual({ value: "n" });
		const undo = await ask("/dashboards/draft/undo", "agent", {
			dashboardId,
			expectedRevision: moved.body.revision,
		});
		expect(undo.status).toBe(200);
		expect(undo.body.draft?.doc.widgets["w1"]?.display).toBeUndefined();
	});

	it("validates a retained selection against the query that was actually edited", async () => {
		const dashboardId = await published("Tasks", 1);
		const replace = (id: string) => ({
			type: "widget.setQuery",
			id: "w1",
			name: "main",
			commandId: "replace",
			query: {
				kind: "aggregate",
				source: "task",
				measures: [
					{ id: "n", measure: "task.count" },
					{ id, measure: "task.count" },
				],
			},
		});
		await edit("agent", dashboardId, [
			{ type: "widget.update", id: "w1", commandId: "note", description: "My note" },
			replace("m2"),
			{ type: "widget.update", id: "w1", display: { value: "m2" }, commandId: "select" },
		]);
		await edit("admin", dashboardId, [replace("other")]);
		await publishAs("admin", dashboardId, "different");
		const options = { dashboardId, head: 2, expectedRevision: 1 };
		const keepTheirs = (...drop: string[]) =>
			ask("/dashboards/draft/rebase", "agent", { ...options, drop });
		expect(codeOf(await keepTheirs("replace"))).toEqual([409, "REPLAY_REFUSED"]);
		const preview = await ask("/dashboards/draft/preview", "agent", { dashboardId });
		expect(preview.body.overlaps).toMatchObject([
			{ commandId: "replace", dropWith: [{ commandId: "select", parts: ["display"] }] },
		]);
		const kept = await keepTheirs("replace", "select");
		expect(kept.status).toBe(200);
		expect(kept.body.doc?.widgets.w1?.description).toBe("My note");
	});

	it("reports competing changes to a tile's description", async () => {
		const id = await published("Receipts", 1);
		await edit("agent", id, [
			{ commandId: "scope", type: "widget.update", id: "w1", description: "Excludes refunds" },
		]);
		const review = () => ask("/dashboards/draft/preview", "agent", { dashboardId: id });
		const description = [
			{ kind: "widget.edited", widget: "w1", title: "Tasks", parts: ["description"] },
		];
		expect((await review()).body.changes).toEqual(description);
		await edit("narrow", id, [
			{
				commandId: "correction",
				type: "widget.update",
				id: "w1",
				description: "Restated through March",
			},
		]);
		await publishAs("narrow", id, "publish-correction");
		const { body } = await review();
		expect(body.changes).toEqual(description);
		expect(body.since).toEqual(description);
		expect(body.overlaps).toEqual([
			{ commandId: "scope", widget: { id: "w1", title: "Tasks" }, parts: ["description"] },
		]);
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

		await edit("admin", id, [add("later", "w2")]);
		await publishAs("admin", id, "later-p");
		const later = await ask("/dashboards/draft/preview", "narrow", { dashboardId: id });
		expect(later.body).toMatchObject({
			base: 2,
			head: 3,
			since: [{ kind: "widget.added", widget: "w2" }],
			overlaps: preview.body.overlaps,
		});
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
