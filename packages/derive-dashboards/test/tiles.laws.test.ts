import type { Doc, StoredQuery, Viewer, Widget } from "@derive-to/dashboards-core";
import { defineModel } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveDashboards, postgresConnection, type RunSql } from "../src/index";

/**
 * Laws of one request's tiles, on every combination of a small world: 37 tiles (a filter per
 * operator and literal, and one grouping), read with every concurrency (one at a time, and 6)
 * and both ways of beginning a transaction (the host's BEGIN then two SETs, or the library's
 * one-round-trip `begin`). Every combination gives the same answers, each the count a literal
 * test in JavaScript gives on the viewer's tenant's rows; every session it opens is read-only,
 * at repeatable read, with a statement timeout.
 */
const STATUSES = ["open", "Open", "ópen", "ópen", "50%", "5_0", "a\\b", "it's", '"q"', "😀"];
const LITERALS = ["open", "ó", "ó", "%", "_", "\\", "'", '"', "😀", "5"];
const OPS = [
	["equals", (s: string, l: string) => s === l],
	["contains", (s: string, l: string) => s.includes(l)],
	["startsWith", (s: string, l: string) => s.startsWith(l)],
] as const;

const ROWS = STATUSES.flatMap((status, i) => [
	{ id: `a${i}`, org: "a", status },
	{ id: `A${i}`, org: "A", status },
	{ id: `b${i}`, org: "b", status },
]);

const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		task: {
			table: "task",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: { status: { kind: "string", column: "status", collation: "binary" } },
		},
	},
});

const count = {
	kind: "aggregate" as const,
	source: "task",
	measures: [{ id: "n" as const, measure: "task.count" }],
};
const WIDGETS = OPS.flatMap(([op, test]) =>
	LITERALS.map((literal, i) => ({
		id: `${op}${i}`,
		query: { ...count, filters: { id: "f", member: "task.status", op, values: [literal] } },
		expected: ROWS.filter((r) => r.org === "a" && test(r.status, literal)).length,
	})),
);
const bar = (id: string, query: StoredQuery): [string, Widget] => [
	id,
	{ kind: "bar", title: id, queries: { main: query } },
];
const doc: Doc = {
	specVersion: 1,
	meta: { title: "Tiles" },
	tabs: [{ id: "main", title: "Main", layout: [] }],
	widgets: Object.fromEntries([
		...WIDGETS.map((w) => bar(w.id, w.query)),
		bar("byStatus", { ...count, dimensions: [{ id: "s", member: "task.status" }] }),
	]),
	controls: [],
	scope: { bySource: {} },
};

const db = new PGlite();
const sessions: unknown[][] = [];
beforeAll(async () => {
	await db.exec(
		`${foldFunctionSql()}; CREATE TABLE task (id text PRIMARY KEY, org_id text, status text COLLATE "C")`,
	);
	for (const r of ROWS) {
		// oxlint-disable-next-line no-await-in-loop -- a few rows, loaded once
		await db.query("INSERT INTO task VALUES ($1, $2, $3)", [r.id, r.org, r.status]);
	}
});
afterAll(() => db.close());

const rowsOf =
	(client: Pick<PGlite, "query">): RunSql =>
	async (text, params) =>
		(await client.query<unknown[]>(text, [...params], { rowMode: "array" })).rows;

/** PGlite is one session, so transactions take turns, as connections from a pool would not. */
let turn: Promise<unknown> = Promise.resolve();
function ownBegin<T>(fn: (run: RunSql) => Promise<T>, begin: string): Promise<T> {
	const mine = turn.then(async () => {
		await db.exec(begin);
		sessions.push(
			Object.values(
				(
					await db.query(
						"SELECT current_setting('transaction_isolation'), current_setting('transaction_read_only'), current_setting('statement_timeout')",
						[],
						{ rowMode: "array" },
					)
				).rows[0] ?? {},
			),
		);
		try {
			const value = await fn(rowsOf(db));
			await db.exec("COMMIT");
			return value;
		} catch (error) {
			await db.exec("ROLLBACK");
			throw error;
		}
	});
	turn = mine.catch(() => null);
	return mine;
}

const viewer = { id: "u1", tenant: { org: "a" }, roles: [] } satisfies Viewer;
function handler(concurrency: number, sendsBegin: boolean) {
	return deriveDashboards({
		drill: true,
		model,
		viewer: () => viewer,
		access: { can: () => true },
		connections: {
			main: postgresConnection({
				run: rowsOf(db),
				...(sendsBegin
					? { sendsBegin: true, transaction: ownBegin }
					: { transaction: (fn) => db.transaction((tx) => fn(rowsOf(tx))) }),
			}),
		},
		dashboards: [{ key: "tiles", document: doc }],
		query: { concurrency },
	}).handler;
}

async function answers(concurrency: number, sendsBegin: boolean): Promise<unknown[]> {
	const response = await handler(
		concurrency,
		sendsBegin,
	)(
		new Request("http://app.test/api/dashboards/dashboards/tiles", {
			method: "POST",
			body: JSON.stringify({
				dashboardId: "default:tiles",
				tiles: [...WIDGETS.map((w) => ({ widgetId: w.id })), { widgetId: "byStatus" }],
			}),
		}),
	);
	const lines = (await response.text())
		.trim()
		.split("\n")
		// The stream is this library's own output: one answer line per tile.
		// oxlint-disable-next-line typescript/no-unsafe-return -- JSON.parse is untyped
		.map((l): { i?: number; result?: { rows?: unknown } } => JSON.parse(l));
	return lines
		.flatMap((l) => (l.i === undefined ? [] : [[l.i, l.result?.rows]]))
		.toSorted((x, y) => Number(x[0]) - Number(y[0]));
}

describe("a request's tiles", () => {
	it("answer the same one at a time and 6 at a time, begun either way, each its literal count", async () => {
		const one = await answers(1, false);
		expect(one).toHaveLength(WIDGETS.length + 1);
		expect(one.slice(0, WIDGETS.length)).toEqual(
			WIDGETS.map((w, i) => [i, [[{ t: "int", v: String(w.expected) }]]]),
		);
		for (const [width, begins] of [
			[6, false],
			[1, true],
			[6, true],
		] as const) {
			// oxlint-disable-next-line no-await-in-loop -- one combination at a time
			expect(await answers(width, begins)).toEqual(one);
		}
		expect(sessions.length).toBe(2 * (WIDGETS.length + 1));
		expect(new Set(sessions.map(([iso, ro]) => `${String(iso)} ${String(ro)}`))).toEqual(
			new Set(["repeatable read on"]),
		);
		expect(sessions.map(([, , timeout]) => timeout)).not.toContain("0");
	}, 60_000);
});
