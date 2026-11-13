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
		baseRevision: draft.revision,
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

describe("an agent's proposal", () => {
	it("keeps its work for each person apart", async () => {
		const id = await published("TwoPeople", 1);
		await edit("agent", id, [add("tp-1", "forAda")]);
		await edit("agentForNarrow", id, [add("tp-2", "forNarrow")]);
		const own = (await ask("/dashboards/draft/start", "agentForNarrow", { dashboardId: id })).body;
		expect(own.authorId).toBe("research-bot");
		const ada = (await ask("/dashboards/proposals", "admin", { dashboardId: id })).body;
		const narrow = (await ask("/dashboards/proposals", "narrow", { dashboardId: id })).body;
		expect(ada.proposals?.[0]?.changes).toEqual([expect.objectContaining({ widget: "forAda" })]);
		expect(narrow.proposals?.[0]?.changes).toEqual([
			expect.objectContaining({ widget: "forNarrow" }),
		]);
	});

	it("undoes the person's own edit after adopting, then the agent's", async () => {
		const id = await published("AdoptUndo", 1);
		await edit("agent", id, [add("au-1", "a1")]);
		await edit("agent", id, [add("au-2", "a2")]);
		const listed = (await ask("/dashboards/proposals", "admin", { dashboardId: id })).body;
		const adopted = await ask("/dashboards/proposals/adopt", "admin", {
			dashboardId: id,
			agentId: "research-bot",
			revision: listed.proposals?.[0]?.revision,
		});
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			baseRevision: adopted.body.revision,
			commands: [add("au-m", "mine")],
		});
		const back = await ask("/dashboards/draft/undo", "admin", {
			dashboardId: id,
			expectedRevision: Number(adopted.body.revision) + 1,
		});
		expect(back.body.undone).toEqual([expect.objectContaining({ id: "mine" })]);
		const after = await ask("/dashboards/get", "admin", { dashboardId: id });
		expect(after.body.hasDraft).toBe(true);
		const reopened = (await ask("/dashboards/draft/start", "admin", { dashboardId: id })).body;
		expect(reopened.changes).toEqual([
			expect.objectContaining({ kind: "widget.added", widget: "a1" }),
			expect.objectContaining({ kind: "widget.added", widget: "a2" }),
		]);
	});

	it("is adopted only as it was checked, and only if the person may read all of it", async () => {
		const id = await published("Checked", 1);
		await edit("agent", id, [add("ck-1", "k1")]);
		const stale = await ask("/dashboards/proposals/adopt", "admin", {
			dashboardId: id,
			agentId: "research-bot",
			revision: 0,
		});
		expect(codeOf(stale)).toEqual([409, "DRAFT_CONFLICT"]);
		await edit("agentForNarrow", id, [byStatus("ck-s", "s")]);
		const listed = (await ask("/dashboards/proposals", "narrow", { dashboardId: id })).body;
		const unreadable = await ask("/dashboards/proposals/adopt", "narrow", {
			dashboardId: id,
			agentId: "research-bot",
			revision: listed.proposals?.[0]?.revision,
		});
		expect(codeOf(unreadable)).toEqual([403, "FORBIDDEN"]);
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
