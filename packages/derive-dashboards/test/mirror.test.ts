import { type Draft, newDoc, type Published } from "@derive-to/dashboards-core";
import { beforeAll, describe, expect, it } from "vitest";
import { call } from "./fixture";
import {
	adapter,
	boardNow,
	dash,
	during,
	FIRST_SAVED,
	note,
	oldSave,
	place,
	prepare,
} from "./mirror-fixture";

/**
 * A product's own table and the library's, both written, neither losing a save (`Mirror`,
 * specs/Mirror.tla). `oldSave` is the older editor; `ask` is the library's API.
 */
beforeAll(prepare);

type Answer = Partial<Draft & Published> & {
	document?: ReturnType<typeof newDoc>;
	dashboards?: { id: string; title: string }[];
	versions?: { version: number; author?: { id: string }; createdAt: string }[];
	error?: { code: string };
};
const ask = async (path: string, body?: unknown, viewer = "admin") => {
	const response = await call(path, viewer, body, { handler: dash.handler });
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- each test reads its own answer's fields
	return response as unknown as { status: number; body: Answer };
};
const tenant = { org: "a" };
const start = (id: string) => ask("/dashboards/draft/start", { dashboardId: id });
const retitle = (id: string, title: string, revision = 0) =>
	ask("/dashboards/draft/apply", {
		dashboardId: id,
		expectedRevision: revision,
		commands: [{ commandId: `${id}-${title}`, type: "widget.update", id: "a", title }],
	});
const publish = (id: string, head: number, revision = 1) =>
	ask("/dashboards/draft/publish", {
		dashboardId: id,
		expectedRevision: revision,
		requestId: `${id}-${String(head)}`,
		head,
	});
/** A board the older editor made, with one tile. */
const made = (id: string) =>
	oldSave(id, "a", () => ({ name: id, tiles: { a: note("A") }, places: [place("a")] }));

describe("a dashboard kept in step with the host's own table", () => {
	it("opens and lists one only the older editor has saved, by who saved it", async () => {
		await made("first");
		const { dashboards: list } = (await ask("/dashboards/list")).body;
		expect(list).toContainEqual(expect.objectContaining({ id: "first", title: "first" }));
		const { body } = await ask("/dashboards/get", { dashboardId: "first" });
		expect(body.document?.widgets.a?.title).toBe("A");
		const { versions } = (await ask("/dashboards/versions", { dashboardId: "first" })).body;
		expect(versions?.map((v) => v.author?.id)).toEqual(["old-editor"]);
		expect(new Date(String(versions?.[0]?.createdAt)).toISOString()).toBe(FIRST_SAVED);
	});

	it("starts its history with the saves from before the library knew it, asked for once", async () => {
		await made("aged");
		// More than one statement writes, so their order is across statements too.
		during.earlier = Array.from({ length: 45 }, (_, n) => `aged ${String(n + 1)}`);
		const { body } = await ask("/dashboards/get", { dashboardId: "aged" });
		expect(body).toMatchObject({ version: 46, document: { meta: { title: "aged" } } });
		await oldSave("aged", "a", (board) => ({ ...board, name: "aged again" }));
		expect((await ask("/dashboards/get", { dashboardId: "aged" })).body).toMatchObject({
			version: 47,
		});
		delete during.earlier;
		const { versions } = (await ask("/dashboards/versions", { dashboardId: "aged" })).body;
		expect(versions?.slice(0, 3).map((v) => [v.version, v.author?.id])).toEqual([
			[47, "old-editor"],
			[46, "old-editor"],
			[45, "first-editor"],
		]);
		const first = await ask("/dashboards/version", { dashboardId: "aged", version: 1 });
		expect(first.body.document?.meta.title).toBe("aged 1");
	});

	it("writes a publish to the host's table in the same transaction", async () => {
		await made("out");
		await start("out");
		await retitle("out", "New");
		expect((await publish("out", 1)).body.version).toBe(2);
		expect((await boardNow("out"))?.tiles.a?.title).toBe("New");
	});

	it("cancels the publish when the host's write fails, and the draft is still there", async () => {
		await made("failing");
		await start("failing");
		await retitle("failing", "Lost?");
		during.saved = () => {
			throw new Error("the host's table is read only");
		};
		const refused = await publish("failing", 1);
		delete during.saved;
		expect(refused.status).toBe(500);
		expect((await boardNow("failing"))?.tiles.a?.title).toBe("A");
		expect((await publish("failing", 1)).body.version).toBe(2);
	});

	it("takes in a save the older editor made while a draft was open, and merges the draft on it", async () => {
		await made("both");
		await start("both");
		await retitle("both", "Mine");
		await oldSave("both", "a", (b) => ({
			...b,
			tiles: { ...b.tiles, b: note("B") },
			places: [...b.places, place("b", 4)],
		}));
		// The version reviewed is not current any more: the person is told, nothing is lost.
		expect((await publish("both", 1)).body.error?.code).toBe("HEAD_MOVED");
		expect((await publish("both", 2)).body).toMatchObject({ version: 3, replayedOn: 2 });
		const board = await boardNow("both");
		expect([board?.tiles.a?.title, board?.tiles.b?.title]).toEqual(["Mine", "B"]);
	});

	it("takes a deletion in, and deletes the host's row with its own", async () => {
		await made("gone");
		await ask("/dashboards/get", { dashboardId: "gone" });
		await oldSave("gone", "a", () => null);
		expect((await ask("/dashboards/get", { dashboardId: "gone" })).status).toBe(404);
		await made("ours");
		await ask("/dashboards/archive", { dashboardId: "ours" });
		expect(await boardNow("ours")).toBeUndefined();
	});

	it("keeps what a save changed as edits, given whole or not", async () => {
		await made("whole");
		await ask("/dashboards/get", { dashboardId: "whole" });
		await oldSave("whole", "a", (b) => ({ ...b, name: "Later" }));
		during.whole = true;
		await ask("/dashboards/get", { dashboardId: "whole" });
		delete during.whole;
		const version = await adapter.findOne({
			table: "dd_dashboard_version",
			where: [
				{ field: "dashboard_id", value: "whole" },
				{ field: "n", value: 2 },
			],
		});
		expect(JSON.stringify(version?.edits)).toContain("Later");
	});

	it("takes each save in once, however many read at the same moment", async () => {
		await made("race");
		await Promise.all(
			Array.from({ length: 6 }, () => ask("/dashboards/get", { dashboardId: "race" })),
		);
		const { versions } = (await ask("/dashboards/versions", { dashboardId: "race" })).body;
		expect(versions).toHaveLength(1);
	});
});

describe("saving a whole document (dash.store())", () => {
	const store = dash.store();
	const author = { id: "importer", kind: "agent" as const };
	const doc = { ...newDoc("Imported"), widgets: { a: note("A") } };
	const placed = { ...doc, tabs: [{ id: "main", title: "Main", layout: [place("a")] }] };

	it("makes the dashboard, then versions of it, each once per request", async () => {
		const save = (document: unknown, requestId: string) =>
			store.saveDocument({ tenant, id: "imported", author, document, requestId });
		expect((await save(placed, "one")).version).toBe(1);
		expect((await save(placed, "one")).version).toBe(1);
		const renamed = { ...placed, meta: { title: "Renamed" } };
		expect((await save(renamed, "two")).version).toBe(2);
		// Nothing changed: no version.
		expect((await save(renamed, "three")).version).toBe(2);
		await expect(save({ ...placed, meta: { title: "Other" } }, "two")).rejects.toMatchObject({
			code: "REQUEST_REUSED",
		});
		expect((await boardNow("imported"))?.name).toBe("Renamed");
	});

	it("answers a retry of a save that changed nothing as it did, whatever was saved since", async () => {
		const quiet = { tenant, id: "quiet", author, document: placed };
		await store.saveDocument({ ...quiet, requestId: "first" });
		const same = { ...quiet, requestId: "same", expectedHead: 1 };
		expect((await store.saveDocument(same)).version).toBe(1);
		// However many unchanged saves come after it.
		await Array.from({ length: 60 }, (_, i) => `again-${String(i)}`).reduce(
			(before, requestId) => before.then(() => store.saveDocument({ ...quiet, requestId })),
			store.saveDocument(same),
		);
		const theirs = { ...placed, meta: { title: "Theirs" } };
		await store.saveDocument({ ...quiet, document: theirs, requestId: "theirs" });
		expect((await store.saveDocument(same)).version).toBe(1);
		expect((await store.get({ tenant, ref: { id: "quiet" } }))?.title).toBe("Theirs");
		await expect(store.saveDocument({ ...same, document: theirs })).rejects.toMatchObject({
			code: "REQUEST_REUSED",
		});
	});

	it("gives the history with every save of the older editor, whoever asks first", async () => {
		await made("history");
		await store.get({ tenant, ref: { id: "history" } });
		await oldSave("history", "a", (b) => ({ ...b, name: "Later" }));
		const since = await store.versionsSince({ tenant, id: "history", after: 1 });
		expect(since.map((v) => v.doc.meta.title)).toEqual(["Later"]);
	});

	it("lists a board only the older editor has saved, as the endpoint does", async () => {
		await made("listed");
		const { items } = await store.list({ tenant, limit: 50 });
		expect(items.map((item) => item.id)).toContain("listed");
	});

	it("refuses a document its edits could not make, and saves nothing", async () => {
		const [tab] = placed.tabs;
		const blank = { ...placed, tabs: [{ ...tab, title: " " }] };
		const save = { tenant, id: "quiet", author, document: blank, requestId: "blank" };
		await expect(store.saveDocument(save)).rejects.toMatchObject({ code: "EDIT_REFUSED" });
		expect((await store.get({ tenant, ref: { id: "quiet" } }))?.currentVersion).toBe(2);
	});

	it("gives every version after one, oldest first", async () => {
		const seen = await store.versionsSince({ tenant, id: "imported", after: 0 });
		expect(seen.map((v) => [v.version, v.doc.meta.title])).toEqual([
			[1, "Imported"],
			[2, "Renamed"],
		]);
		expect(await store.versionsSince({ tenant, id: "imported", after: 2 })).toEqual([]);
	});

	it("refuses a document that is not one, an id that is taken, and a head that moved", async () => {
		const save = { tenant, id: "imported", author, document: placed, requestId: "x" };
		await expect(store.saveDocument({ ...save, document: { nope: 1 } })).rejects.toMatchObject({
			code: "DOCUMENT_INVALID",
		});
		await expect(store.saveDocument({ ...save, expectedHead: 1 })).rejects.toMatchObject({
			code: "VERSION_CONFLICT",
		});
		await expect(store.saveDocument({ ...save, tenant: { org: "b" } })).rejects.toMatchObject({
			code: "DASHBOARD_ID_TAKEN",
		});
	});
});
