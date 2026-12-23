import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { createTables, deriveDashboards, postgresStore } from "../src/index";
import { call, fixtureOptions } from "./fixture";

/**
 * What editing costs the store, in statements: each operation's count is the same whatever the
 * draft's length, so a long draft edits, previews and publishes as fast as a short one.
 */

const db = new PGlite();
const statements: string[] = [];
const counted = async (text: string, params: readonly unknown[]) => {
	statements.push(text);
	return (await db.query<Record<string, unknown>>(text, [...params])).rows;
};
const store = postgresStore({
	run: counted,
	transaction: (fn) =>
		db.transaction((tx) =>
			fn(async (text, params) => {
				statements.push(text);
				return (await tx.query<Record<string, unknown>>(text, [...params])).rows;
			}),
		),
});
const { options } = fixtureOptions();
const dash = deriveDashboards({
	...options,
	database: store,
	access: { can: () => true },
});
const ask = async (path: string, body?: unknown) =>
	(await call(path, "admin", body, { handler: dash.handler })) as { body: Record<string, unknown> };

beforeAll(async () => {
	await createTables(store);
});

const rename = (n: number) => ({
	commandId: `r${String(n)}`,
	type: "meta.set",
	title: `T${String(n)}`,
});

/** The statements one call makes. */
async function cost(path: string, body: unknown) {
	statements.length = 0;
	const answer = await ask(path, body);
	return { n: statements.length, answer, statements: [...statements] };
}

/** A new dashboard, its draft edited `edits` times, one command each. */
async function drafted(edits: number) {
	const made = await ask("/dashboards/new", { title: "Cost" });
	const dashboardId = String(made.body["dashboardId"]);
	for (let n = 0; n < edits; n += 1)
		// oxlint-disable-next-line no-await-in-loop -- each edit names the revision before it
		await ask("/dashboards/draft/apply", {
			dashboardId,
			expectedRevision: n,
			commands: [rename(n)],
		});
	return dashboardId;
}

describe("what editing costs the store", () => {
	it("is a fixed number of statements, the same for a draft of 2 edits and one of 60", async () => {
		const measure = async (edits: number) => {
			const id = await drafted(edits);
			const apply = await cost("/dashboards/draft/apply", {
				dashboardId: id,
				expectedRevision: edits,
				commands: [rename(1000), { ...rename(1001), title: "U" }],
			});
			const undo = await cost("/dashboards/draft/undo", {
				dashboardId: id,
				expectedRevision: edits + 1,
			});
			const preview = await cost("/dashboards/draft/preview", { dashboardId: id });
			const publish = await cost("/dashboards/draft/publish", {
				dashboardId: id,
				expectedRevision: edits + 2,
				requestId: `p${String(edits)}`,
				head: 0,
			});
			const inserts = apply.statements.filter((t) =>
				t.startsWith('INSERT INTO "dd_dashboard_draft_command"'),
			);
			return {
				apply: apply.n,
				undo: undo.n,
				preview: preview.n,
				publish: publish.n,
				inserts: inserts.length,
			};
		};
		// One read of the dashboard for the request's checks, one in the write's own transaction.
		// A publish reads what it would make first (to check it for its author), then writes it with
		// the edits that made it.
		const expected = { apply: 6, undo: 6, preview: 3, publish: 11, inserts: 1 };
		expect(await measure(2)).toEqual(expected);
		expect(await measure(60)).toEqual(expected);
	});
});

describe("what reading costs the store", () => {
	it("opens a published dashboard in 3 statements, its row read once for access and load", async () => {
		const id = await drafted(1);
		await ask("/dashboards/draft/publish", {
			dashboardId: id,
			expectedRevision: 1,
			requestId: "read",
			head: 0,
		});
		const get = await cost("/dashboards/get", { dashboardId: id });
		expect(get.answer.body["version"]).toBe(1);
		expect(get.statements.filter((s) => s.includes('FROM "dd_dashboard"')).length).toBe(1);
		expect(get.n).toBe(3);
	});
});
