import { isDeepStrictEqual } from "node:util";
import {
	type Command,
	composeTile,
	type DateRange,
	type Doc,
	newDoc,
} from "@derive-to/dashboards-core";
import { assert, beforeAll, expect, it } from "vitest";
import { createTables, deriveDashboards } from "../src/index";
import { createStore } from "../src/store/writer";
import { db, fixtureOptions } from "./fixture";
import { pgliteAdapter } from "./pglite-adapter";

const database = pgliteAdapter(db);
const options = fixtureOptions().options;
const native = deriveDashboards({ ...options, database }).api;
const withRule = (omit: (doc: Doc) => boolean) =>
	deriveDashboards({ ...options, database, omitDateRange: omit }).api;
const queryDates = withRule(() => true);

beforeAll(() => createTables(database));

const person = { id: "u1", tenant: { org: "a" }, roles: ["admin"] };
const agent = { ...person, agent: { for: person.id } };

it.for([person, agent])(
	"new drafts agree with their stored base and old request IDs still retry for %j",
	async (viewer) => {
		const title = "Tasks";
		const original = newDoc(title);
		const expected = { ...original, scope: { bySource: {} } };
		const create = (requestId: string) => ({ viewer, body: { title, requestId } });
		const old = await native.newDashboard(create("before"));
		expect(old.doc).toEqual(original);
		const retry = await queryDates.newDashboard(create("before"));
		expect(retry).toEqual({ ...old, doc: expected });
		const draft = await queryDates.newDashboard(create("after"));
		expect(draft.doc).toEqual(expected);
		expect(await queryDates.newDashboard(create("after"))).toEqual(draft);
		await expect(
			queryDates.newDashboard({ viewer, body: { title: "Other", requestId: "after" } }),
		).rejects.toMatchObject({ code: "REQUEST_REUSED" });
		const row = (id: string) =>
			database.findOne({
				table: "dd_dashboard_draft",
				where: [{ field: "dashboard_id", value: id }],
			});
		const before = await row(old.dashboardId);
		const after = await row(draft.dashboardId);
		expect([before?.spec, before?.base_spec]).toEqual([original, original]);
		expect([after?.spec, after?.base_spec]).toEqual([expected, expected]);
	},
);

it("the period choice commutes with history, copy, undo, and restore without losing a lock", async () => {
	const viewer = person;
	const { dashboardId } = await native.newDashboard({ viewer, body: { title: "Tasks" } });
	const body = { dashboardId };
	const lock = {
		id: "only-open",
		on: "task",
		filter: { id: "f", member: "task.status", op: "equals", values: ["open"] },
	} as const;
	const locked = await native.applyDraft({
		viewer,
		body: {
			dashboardId,
			expectedRevision: 0,
			commands: [{ commandId: "lock", type: "lock.set", entry: lock }],
		},
	});
	await native.publishDraft({
		viewer,
		body: { dashboardId, expectedRevision: 1, requestId: "original", head: 0 },
	});
	const api = queryDates;
	const expected = { ...locked.draft.doc, scope: { bySource: {}, lock: [lock] } };
	expect((await api.getDashboard({ viewer, body })).document).toEqual(expected);
	const first = { dashboardId, version: 1 };
	expect((await api.version({ viewer, body: first })).document).toEqual(expected);
	const copy = await api.newDashboard({ viewer, body: { title: "Copy", from: first } });
	expect(copy.doc).toEqual({ ...expected, meta: { title: "Copy" } });
	const draft = await native.startDraft({ viewer, body });
	const guard = { dashboardId, expectedGeneration: draft.generation, expectedRevision: 0 };
	const rename = {
		viewer,
		body: { ...guard, commands: [{ type: "meta.set", commandId: "rename", title: "Revised" }] },
	} as const;
	const changed = await api.applyDraft(rename);
	expect((await api.applyDraft(rename)).draft).toEqual(changed.draft);
	const undo = await api.undoDraft({ viewer, body: { ...guard, expectedRevision: 1 } });
	expect(undo.draft.doc).toEqual(expected);
	const revision = await api.applyDraft({ viewer, body: { ...rename.body, expectedRevision: 2 } });
	await api.publishDraft({
		viewer,
		body: { ...guard, expectedRevision: revision.draft.revision, requestId: "change", head: 1 },
	});
	await api.restore({ viewer, body: { ...first, requestId: "restore" } });
	expect((await native.getDashboard({ viewer, body })).document).toEqual(expected);
	expect((await native.version({ viewer, body: first })).document).toEqual(locked.draft.doc);
});

it("the first customized draft stores the dates its editor sees while the built-in stays unchanged", async () => {
	const builtIn = newDoc("Tasks");
	const { api } = deriveDashboards({
		...fixtureOptions(builtIn).options,
		database,
		omitDateRange: () => true,
	});
	const body = { dashboardId: "default:tasks" };
	const current = await api.getDashboard({ viewer: person, body });
	expect(current.document).toEqual(builtIn);
	const draft = await api.startDraft({ viewer: person, body });
	expect(draft.doc).toEqual({ ...builtIn, scope: { bySource: {} } });
	const row = await database.findOne({
		table: "dd_dashboard",
		where: [{ field: "key", value: "tasks" }],
	});
	const stored = await database.findOne({
		table: "dd_dashboard_draft",
		where: [{ field: "dashboard_id", value: row?.id }],
	});
	expect([stored?.spec, stored?.base_spec]).toEqual([draft.doc, draft.doc]);
	expect((await api.getDashboard({ viewer: person, body })).document).toEqual(builtIn);
});

const apply = (
	api: typeof native,
	body: { dashboardId: string },
	expectedRevision: number,
	...commands: Command[]
) => api.applyDraft({ viewer: person, body: { ...body, expectedRevision, commands } });

async function published(api = native, ...commands: Command[]) {
	const { dashboardId } = await api.newDashboard({ viewer: person, body: { title: "One" } });
	const body = { dashboardId };
	const expectedRevision =
		commands.length === 0 ? 0 : (await apply(api, body, 0, ...commands)).draft.revision;
	await api.publishDraft({
		viewer: person,
		body: { dashboardId, head: 0, expectedRevision, requestId: "initial" },
	});
	return body;
}

it("retrying a copy keeps its request identity when the date rule is enabled", async () => {
	const from = { ...(await published()), version: 1 };
	const request = { viewer: person, body: { title: "Copy", requestId: "copy", from } };
	const first = await native.newDashboard(request);
	const retry = await queryDates.newDashboard(request);
	expect(retry.dashboardId).toBe(first.dashboardId);
	expect(retry.doc.scope).toEqual({ bySource: {} });
	await expect(
		queryDates.newDashboard({ ...request, body: { ...request.body, title: "Two" } }),
	).rejects.toMatchObject({ code: "REQUEST_REUSED" });
});

it("a copy retains its request identity after disabling a date rule", async () => {
	const from = { ...(await published()), version: 1 };
	const request = { viewer: person, body: { title: "Copy", requestId: "after-rule", from } };
	const first = await queryDates.newDashboard(request);
	expect(first.doc.scope).toEqual({ bySource: {} });
	expect(await native.newDashboard(request)).toEqual(first);
});

const february = { from: "2020-02-01", to: "2020-03-01" };
const dated = (range: DateRange) =>
	({
		kind: "aggregate",
		source: "task",
		measures: [{ id: "n", measure: "task.count" }],
		time: { dimension: "task.createdAt", range },
	}) as const;

const datedDashboard = () =>
	published(native, {
		commandId: "add",
		type: "widget.add",
		id: "w1",
		tab: "main",
		at: { x: 0, y: 0, w: 4, h: 3 },
		widget: { kind: "number", title: "Total", queries: { main: dated(february) } },
	});

const effective = (doc: Doc) =>
	composeTile({ model: options.model, doc, widgetId: "w1" }).query.time?.range;

const datesWithControl = withRule((doc) => doc.controls.length === 0);
const remove = { commandId: "remove", type: "control.remove", id: "period" } as const;
const rename = { commandId: "rename", type: "meta.set", title: "Other" } as const;

it("undo preserves the exact dates at the preceding revision after a control changes", async () => {
	const api = datesWithControl;
	const viewer = person;
	const body = await datedDashboard();
	const before = await api.startDraft({ viewer, body });
	const control = before.doc.controls[0];
	assert.isDefined(control);
	const removed = await apply(api, body, 0, remove);
	expect(effective(removed.draft.doc)).toEqual(february);
	const restored = await apply(api, body, 1, {
		commandId: "replace",
		type: "control.add",
		control,
	});
	expect(restored.draft.doc).toEqual(before.doc);
	await apply(api, body, 2, rename);
	const result = await api.undoDraft({ viewer, body: { ...body, expectedRevision: 3 } });
	expect(result.draft.doc).toEqual(restored.draft.doc);
});

async function concurrentEdits() {
	const api = datesWithControl;
	const body = await datedDashboard();
	const other = { ...person, id: "u2" };
	await Promise.all([person, other].map((viewer) => api.startDraft({ viewer, body })));
	const edit = await apply(api, body, 0, remove);
	await api.applyDraft({
		viewer: other,
		body: { ...body, expectedRevision: 0, commands: [rename] },
	});
	await api.publishDraft({
		viewer: other,
		body: { ...body, head: 1, expectedRevision: 1, requestId: "other" },
	});
	return { api, body, edit };
}

it("the period survives replay on a concurrent publication exactly as reviewed", async () => {
	const { api, body, edit } = await concurrentEdits();
	expect(edit.draft.doc.scope).toEqual({ bySource: {} });
	expect(effective(edit.draft.doc)).toEqual(february);
	const preview = await api.previewDraft({ viewer: person, body });
	expect(preview.doc).toEqual({ ...edit.draft.doc, meta: { title: rename.title } });
	await api.publishDraft({
		viewer: person,
		body: { ...body, head: 2, expectedRevision: 1, requestId: "mine" },
	});
	expect((await native.getDashboard({ viewer: person, body })).document).toEqual(preview.doc);
});

it("a rebased draft agrees with its preview and can restore the head's period", async () => {
	const { api, body } = await concurrentEdits();
	const viewer = person;
	const head = (await api.getDashboard({ viewer, body })).document;
	const control = head.controls[0];
	assert.isDefined(control);
	const preview = await api.previewDraft({ viewer, body });
	const rebased = await api.rebaseDraft({
		viewer,
		body: { ...body, expectedRevision: 1, head: 2 },
	});
	expect(rebased.doc).toEqual(preview.doc);
	expect(effective(rebased.doc)).toEqual(february);
	const restored = await apply(api, body, rebased.revision, {
		commandId: "replace",
		type: "control.add",
		control,
	});
	expect(restored.draft.doc).toEqual(head);
	expect(restored.draft.changes).toEqual([]);
});

it("a draft edited before enabling a date rule still undoes to the document it reopened", async () => {
	const viewer = person;
	const { dashboardId } = await native.newDashboard({ viewer, body: { title: "Open" } });
	const body = { dashboardId };
	await apply(native, body, 0, {
		commandId: "describe",
		type: "meta.set",
		description: "Old draft",
	});
	const api = withRule((doc) => doc.meta.description === undefined);
	const opened = await api.startDraft({ viewer, body });
	expect(opened.doc.scope).toEqual({ bySource: {} });
	await apply(api, body, 1, rename);
	const restored = await api.undoDraft({ viewer, body: { ...body, expectedRevision: 2 } });
	expect(restored.draft.doc).toEqual(opened.doc);
});

it("a command and its inverse leave the published period and effective query unchanged", async () => {
	const api = datesWithControl;
	const viewer = person;
	const body = await datedDashboard();
	const before = await api.startDraft({ viewer, body });
	const control = before.doc.controls[0];
	assert.isDefined(control);
	const after = await apply(api, body, 0, remove, {
		commandId: "replace",
		type: "control.add",
		control,
	});
	const preview = await api.previewDraft({ viewer, body });
	expect(after.draft.changes).toEqual([]);
	expect(preview.changes).toEqual([]);
	await api.publishDraft({
		viewer,
		body: { ...body, expectedRevision: 1, head: 1, requestId: "publish" },
	});
	const saved = await api.getDashboard({ viewer, body });
	const documents = [after.draft.doc, preview.doc, saved.document];
	expect
		.soft(documents.map((doc) => effective(doc)))
		.toEqual(documents.map(() => effective(before.doc)));
	expect(documents).toEqual(documents.map(() => before.doc));
});

it("undoing a rename leaves a legacy draft intact after a temporary match with the dashboard period", async () => {
	const viewer = person;
	const body = await datedDashboard();
	const before = await native.startDraft({ viewer, body });
	const range = before.doc.scope.dateRange;
	assert.isDefined(range);
	const change = (commandId: string, date: DateRange) =>
		({ type: "widget.setQuery", commandId, id: "w1", name: "main", query: dated(date) }) as const;
	await apply(native, body, 0, change("match", range), change("revert", february));
	const api = withRule((doc) =>
		isDeepStrictEqual(doc.widgets.w1?.queries.main?.time?.range, range),
	);
	const opened = await api.startDraft({ viewer, body });
	expect(opened.doc).toEqual(before.doc);
	await apply(api, body, 1, rename);
	const undone = await api.undoDraft({ viewer, body: { ...body, expectedRevision: 2 } });
	expect.soft(effective(undone.draft.doc)).toEqual(range);
	expect(undone.draft.doc).toEqual(opened.doc);
});

it("a copy retains the source's dates before retitling and retries an older normalized request", async () => {
	const viewer = person;
	const from = { ...(await published()), version: 1 };
	const api = withRule((doc) => doc.meta.title === "One");
	const original = await api.version({ viewer, body: from });
	const title = "Another";
	const copy = { ...original.document, meta: { title } };
	expect(copy.scope).toEqual({ bySource: {} });
	const made = await api.newDashboard({ viewer, body: { from, title } });
	expect.soft(made.doc).toEqual(copy);
	const requestId = "old-normalized";
	const prior = await createStore({ db: database }).startDraft({
		tenant: viewer.tenant,
		author: { id: viewer.id },
		target: { create: copy, requestId },
	});
	const retry = await api.newDashboard({ viewer, body: { from, title, requestId } });
	expect(retry).toEqual({ ...prior, guardedDraftWrites: true });
});

it("a new blank and a copy with no stored dashboard range have distinct request identities in either order", async () => {
	const viewer = person;
	const api = queryDates;
	const from = { ...(await published(api)), version: 1 };
	const blank = { title: "Same", requestId: "blank-first" };
	const copy = { title: blank.title, from, requestId: "copy-first" };
	await api.newDashboard({ viewer, body: blank });
	await api.newDashboard({ viewer, body: copy });
	await expect(api.newDashboard({ viewer, body: { ...blank, from } })).rejects.toMatchObject({
		code: "REQUEST_REUSED",
	});
	await expect(
		api.newDashboard({ viewer, body: { ...blank, requestId: copy.requestId } }),
	).rejects.toMatchObject({ code: "REQUEST_REUSED" });
});

it("a creation request identifies the operation and its immutable source, even for equal documents", async () => {
	const from = { ...(await published()), version: 1 };
	const same = { ...(await published()), version: 1 };
	const normalized = { ...(await published(queryDates)), version: 1 };
	const sources = [{}, { from }, { from: same }, { from: normalized }];
	await Promise.all(
		sources.map(async (source, i) => {
			const requestId = `equal-${i}`;
			const title = "Same";
			const create = (item: typeof source) =>
				queryDates.newDashboard({
					viewer: person,
					body: { title, requestId, ...item },
				});
			const made = await create(source);
			expect(await create(source)).toEqual(made);
			await Promise.all(
				sources
					.filter((item) => item !== source)
					.map(async (item) => {
						await expect.soft(create(item)).rejects.toMatchObject({ code: "REQUEST_REUSED" });
					}),
			);
		}),
	);
});

it("the runtime applies one period choice to ordinary reads and transactions on the same adapter", async () => {
	const api = deriveDashboards({
		...options,
		database,
		omitDateRange: () => true,
	}).api;
	const body = await published(api);
	const preview = (await api.startDraft({ viewer: person, body })).doc;
	const current = (await api.getDashboard({ viewer: person, body })).document;
	expect.soft(preview.scope).toEqual({ bySource: {} });
	expect(current).toEqual(preview);
});

it("an explicit stored draft period wins over the original default through undo and publication", async () => {
	const viewer = person;
	const { dashboardId, doc } = await native.newDashboard({ viewer, body: { title: "History" } });
	const body = { dashboardId };
	const edited = await apply(native, body, 0, {
		commandId: "add",
		type: "widget.add",
		id: "w1",
		tab: "main",
		at: { x: 0, y: 0, w: 4, h: 3 },
		widget: { kind: "number", title: "Activity", queries: { main: dated(february) } },
	});
	const combined = { from: "2020-01-01", to: "2020-03-01" };
	const fixed = { ...edited.draft.doc, scope: { ...doc.scope, dateRange: combined } };
	await database.updateMany({
		table: "dd_dashboard_draft",
		where: [{ field: "dashboard_id", value: dashboardId }],
		set: { spec: fixed },
	});
	const api = withRule((draft) => isDeepStrictEqual(draft, newDoc(draft.meta.title)));
	expect.soft((await api.startDraft({ viewer, body })).doc).toEqual(fixed);
	const changed = await apply(api, body, 1, rename);
	expect.soft(effective(changed.draft.doc)).toEqual(combined);
	const back = await api.undoDraft({ viewer, body: { ...body, expectedRevision: 2 } });
	expect.soft(back.draft.doc).toEqual(fixed);
	expect.soft((await api.previewDraft({ viewer, body })).doc).toEqual(fixed);
	await api.publishDraft({
		viewer,
		body: { ...body, head: 0, expectedRevision: 3, requestId: "p1" },
	});
	expect((await api.getDashboard({ viewer, body })).document).toEqual(fixed);
});
