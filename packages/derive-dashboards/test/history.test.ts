import { beforeAll, describe, expect, it } from "vitest";
import { add, ask, idOf, ready, widgetIds } from "./draft-fixture";

beforeAll(() => ready);

/** Makes a dashboard and publishes `widgets` versions of it, one widget more each time. */
async function published(title: string, widgets: number) {
	const id = idOf((await ask("/dashboards/new", "admin", { title })).body);
	for (let n = 1; n <= widgets; n += 1) {
		// oxlint-disable-next-line no-await-in-loop -- each version builds on the one before
		await ask("/dashboards/edit", "admin", { dashboardId: id });
		// oxlint-disable-next-line no-await-in-loop -- in order
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			baseRevision: 0,
			commands: [add(`${title}-${n}`, `w${n}`)],
		});
		// oxlint-disable-next-line no-await-in-loop -- in order
		await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: `${title}-p${n}`,
		});
	}
	return id;
}

describe("a new dashboard before its first publish", () => {
	it("is made once per request id, and only its maker sees, lists and opens it", async () => {
		const first = await ask("/dashboards/new", "admin", { title: "Mine", requestId: "n1" });
		const again = await ask("/dashboards/new", "admin", { title: "Mine", requestId: "n1" });
		const id = idOf(first.body);
		expect(idOf(again.body)).toBe(id);
		const listed = (await ask("/dashboards/list", "admin")).body.dashboards;
		expect(listed).toContainEqual({ id, title: "Mine", version: 0, unpublished: true });
		const others = (await ask("/dashboards/list", "member")).body;
		expect(others.dashboards).not.toContainEqual(expect.objectContaining({ id }));
		expect(others.can).toEqual({ create: false });
		expect((await ask("/dashboards/get", "admin", { dashboardId: id })).body).toMatchObject({
			id,
			version: 0,
			unpublished: true,
		});
		expect((await ask("/dashboards/get", "narrow", { dashboardId: id })).status).toBe(404);
		const gone = await ask("/dashboards/draft/discard", "admin", {
			dashboardId: id,
			expectedRevision: 0,
		});
		expect(gone.body).toEqual({ discarded: true, removed: true });
	});
});

describe("a dashboard's history", () => {
	it("lists versions newest first, and a restore publishes an old one as the next version", async () => {
		const id = await published("Hist", 2);
		const listed = (await ask("/dashboards/versions", "admin", { dashboardId: id })).body;
		expect(listed.versions).toMatchObject([
			{ version: 2, basedOn: 1, author: { id: "u1", kind: "user" } },
			{ version: 1, author: { id: "u1" } },
		]);
		const restore = { dashboardId: id, version: 1, requestId: "back-1" };
		expect((await ask("/dashboards/restore", "admin", restore)).body).toEqual({
			dashboardId: id,
			version: 3,
		});
		expect((await ask("/dashboards/restore", "admin", restore)).body).toMatchObject({ version: 3 });
		const now = await ask("/dashboards/get", "member", { dashboardId: id });
		expect([now.body.version, widgetIds(now.body)]).toEqual([3, ["w1"]]);
		const history = (await ask("/dashboards/versions", "member", { dashboardId: id })).body;
		expect(history.versions?.[0]).toMatchObject({ version: 3, basedOn: 2, restoredFrom: 1 });
	});

	it("refuses restoring the current version, one that does not exist, or without edit", async () => {
		const id = await published("Refuse", 1);
		const current = await ask("/dashboards/restore", "admin", {
			dashboardId: id,
			version: 1,
			requestId: "r-cur",
		});
		expect([current.status, current.body.error?.code]).toEqual([409, "VERSION_CONFLICT"]);
		const missing = await ask("/dashboards/restore", "admin", {
			dashboardId: id,
			version: 9,
			requestId: "r-miss",
		});
		expect(missing.status).toBe(404);
		const member = await ask("/dashboards/restore", "member", {
			dashboardId: id,
			version: 1,
			requestId: "r-mem",
		});
		expect(member.status).toBe(403);
	});

	it("has no history for a built-in nobody has published over", async () => {
		const fresh = await ask("/dashboards/versions", "member", { dashboardId: "default:tasks" });
		expect(fresh.body).toEqual({ versions: [] });
	});

	it("closes a draft with no edits without making a version, and offers a waiting draft", async () => {
		const id = await published("Quiet", 1);
		await ask("/dashboards/edit", "admin", { dashboardId: id });
		expect((await ask("/dashboards/get", "admin", { dashboardId: id })).body.hasDraft).toBe(true);
		expect(
			(await ask("/dashboards/get", "member", { dashboardId: id })).body.hasDraft,
		).toBeUndefined();
		const quiet = await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 0,
			requestId: "quiet-1",
		});
		expect(quiet.body).toEqual({ dashboardId: id, version: 1 });
		expect(
			(await ask("/dashboards/versions", "admin", { dashboardId: id })).body.versions,
		).toHaveLength(1);
		expect(
			(await ask("/dashboards/get", "admin", { dashboardId: id })).body.hasDraft,
		).toBeUndefined();
	});

	it("answers a retried quiet publish with the version, not a closed draft", async () => {
		const id = await published("Retry", 1);
		await ask("/dashboards/edit", "admin", { dashboardId: id });
		const quiet = { dashboardId: id, expectedRevision: 0, requestId: "quiet-retry" };
		expect((await ask("/dashboards/draft/publish", "admin", quiet)).body).toMatchObject({
			version: 1,
		});
		expect((await ask("/dashboards/draft/publish", "admin", quiet)).body).toMatchObject({
			version: 1,
		});
	});

	it("shows who published only to editors, and refuses restoring a built-in with no versions", async () => {
		const id = await published("Who", 1);
		const seen = (await ask("/dashboards/versions", "member", { dashboardId: id })).body.versions;
		expect(seen?.[0]).not.toHaveProperty("author");
		const builtIn = await ask("/dashboards/restore", "admin", {
			dashboardId: "default:tasks",
			version: 1,
			requestId: "no-versions",
		});
		expect([builtIn.status, builtIn.body.error?.code]).toEqual([404, "NOT_FOUND"]);
	});
});

describe("a request id for a new dashboard", () => {
	it("belongs to the person who sent it: another's same id makes their own dashboard", async () => {
		const mine = idOf(
			(await ask("/dashboards/new", "admin", { title: "A", requestId: "same" })).body,
		);
		const theirs = idOf(
			(await ask("/dashboards/new", "narrow", { title: "B", requestId: "same" })).body,
		);
		expect(theirs).not.toBe(mine);
		expect((await ask("/dashboards/get", "narrow", { dashboardId: mine })).status).toBe(404);
	});

	it("keeps a built-in in the list when its maker discards an unpublished copy", async () => {
		await ask("/dashboards/edit", "narrow", { dashboardId: "default:tasks" });
		const gone = await ask("/dashboards/draft/discard", "narrow", {
			dashboardId: "default:tasks",
			expectedRevision: 0,
		});
		expect(gone.body).toEqual({ discarded: true, removed: false });
	});

	it("gives a restore the checks an edit gets: every query readable, a changed lock needs manage", async () => {
		const id = await published("Guard", 1);
		const statusWidget = {
			...add("g-s", "s"),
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
		};
		const lock = {
			commandId: "g-l",
			type: "lock.set",
			entry: {
				id: "only-open",
				on: "task",
				filter: { id: "f", member: "task.status", op: "equals", values: ["open"] },
			},
		};
		await ask("/dashboards/edit", "admin", { dashboardId: id });
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			baseRevision: 0,
			commands: [statusWidget, lock],
		});
		await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "g-p2",
		});
		// Version 1 has no lock: bringing it back loosens the lock, which needs manage.
		const looser = await ask("/dashboards/restore", "narrow", {
			dashboardId: id,
			version: 1,
			requestId: "g-r1",
		});
		expect([looser.status, looser.body.error?.code]).toEqual([403, "FORBIDDEN"]);
		await ask("/dashboards/edit", "admin", { dashboardId: id });
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			baseRevision: 0,
			commands: [{ commandId: "g-rm", type: "widget.remove", id: "s" }],
		});
		await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "g-p3",
		});
		// Version 2 reads status, which the narrow editor may not: they cannot bring it back.
		const unreadable = await ask("/dashboards/restore", "narrow", {
			dashboardId: id,
			version: 2,
			requestId: "g-r2",
		});
		expect([unreadable.status, unreadable.body.error?.code]).toEqual([403, "FORBIDDEN"]);
		expect(
			(
				await ask("/dashboards/restore", "admin", {
					dashboardId: id,
					version: 2,
					requestId: "g-r3",
				})
			).body,
		).toMatchObject({ version: 4 });
	});
});
