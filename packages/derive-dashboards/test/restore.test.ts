import { beforeAll, describe, expect, it } from "vitest";
import { createStore } from "../src/store/writer";
import { adapter, add, ask, published, ready } from "./draft-fixture";

beforeAll(() => ready);

describe("a restore", () => {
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
		await ask("/dashboards/draft/start", "admin", { dashboardId: id });
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [statusWidget, lock],
		});
		await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "g-p2",
			head: 1,
		});
		// Version 1 has no lock: bringing it back loosens the lock, which needs manage.
		const looser = await ask("/dashboards/restore", "narrow", {
			dashboardId: id,
			version: 1,
			requestId: "g-r1",
		});
		expect([looser.status, looser.body.error?.code]).toEqual([403, "FORBIDDEN"]);
		await ask("/dashboards/draft/start", "admin", { dashboardId: id });
		await ask("/dashboards/draft/apply", "admin", {
			dashboardId: id,
			expectedRevision: 0,
			commands: [{ commandId: "g-rm", type: "widget.remove", id: "s" }],
		});
		await ask("/dashboards/draft/publish", "admin", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "g-p3",
			head: 2,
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

	it("refuses a restore checked against a version that is no longer current", async () => {
		const id = await published("Moved", 2);
		const restore = createStore({ db: adapter }).restore({
			tenant: { org: "a" },
			id,
			author: { id: "u1" },
			version: 1,
			requestId: "stale",
			expectedHead: 1,
		});
		await expect(restore).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
	});
});
