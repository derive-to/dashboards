import { setTimeout } from "node:timers/promises";
import {
	canonical,
	type Doc,
	defineModel,
	type StoredFilter,
	type StoredQuery,
	type TileLine,
} from "@derive-to/dashboards-core";
import { array, assert, asyncProperty, integer, nat, subarray } from "fast-check";
import { describe, expect, it } from "vitest";
import { deriveDashboards, postgresConnection, type RunSql } from "../src/index";

/**
 * The law of a shared read: tiles that ask the same are answered from one read, and each is told
 * exactly what it is told alone. A board is any list of tiles over a pool of queries that differ
 * in one thing each, read by a person who may see any mix of the fields; the database says which
 * statement it was asked, so a tile given another's rows is seen.
 */
const text = (column: string) => ({ kind: "string", column, collation: "binary" }) as const;
const model = defineModel({
	version: 1,
	sources: {
		task: {
			table: "task",
			in: "main",
			key: ["id"],
			policy: "all",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: { status: text("status"), team: text("team") },
		},
	},
});

const by = (member: string, more: Partial<StoredQuery> = {}): StoredQuery => ({
	kind: "aggregate",
	source: "task",
	measures: [{ id: "n", measure: "task.count" }],
	dimensions: [{ id: "d", member }],
	...more,
});
const status = (value: string): StoredFilter => ({
	id: "only",
	member: "task.status",
	op: "in",
	values: [value],
});
const POOL: readonly StoredQuery[] = [
	by("task.status"),
	by("task.team"),
	by("task.status", { limit: 2 }),
	by("task.status", { filters: status("open") }),
	by("task.status", { filters: status("done") }),
	by("task.team", { filters: status("open") }),
];
/** The fields each of them reads, which a person may be refused. */
const READS = [["status"], ["team"], ["status"], ["status"], ["status"], ["team", "status"]];

const documentOf = (queries: readonly StoredQuery[]): Doc => ({
	specVersion: 1,
	meta: { title: "Shared" },
	tabs: [
		{
			id: "main",
			title: "Main",
			layout: queries.map((_, y) => ({ widget: `w${String(y)}`, x: 0, y, w: 6, h: 1 })),
		},
	],
	widgets: Object.fromEntries(
		queries.map((main, i) => [`w${String(i)}`, { kind: "bar", title: "Tasks", queries: { main } }]),
	),
	controls: [],
	scope: { bySource: {} },
});

type Setting = {
	refused?: readonly string[];
	deadlineMs?: number;
	/** How many tiles read at once. */
	concurrency?: number;
	run: RunSql;
};

/** Asks a server for tiles in one request; the answer of each, in the tiles' order. */
function asking(queries: readonly StoredQuery[], setting: Setting) {
	const { refused = [], concurrency = 2, deadlineMs, run } = setting;
	const { handler } = deriveDashboards({
		model,
		secret: "a secret of thirty-two bytes or more",
		now: () => new Date(Date.UTC(2026, 11, 26)),
		viewer: () => ({ id: "ann", roles: [] }),
		access: {
			everyRead: true,
			can: (_viewer, _verb, resource) =>
				!("id" in resource && refused.includes(resource.id.replace("task.", ""))),
		},
		connections: { main: postgresConnection({ run }) },
		hosted: { get: () => ({ title: "Shared", version: 1, document: documentOf(queries) }) },
		query: { concurrency, ...(deadlineMs === undefined ? {} : { deadlineMs }) },
	});
	return async (tiles: readonly number[]) => {
		const response = await handler(
			new Request("http://app.test/api/dashboards/dashboards/tiles", {
				method: "POST",
				body: JSON.stringify({
					dashboardId: "shared",
					tiles: tiles.map((i) => ({ widgetId: `w${String(i)}` })),
				}),
			}),
		);
		const lines = (await response.text())
			.trim()
			.split("\n")
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the library's own answer
			.map((line) => JSON.parse(line, unsealed) as TileLine)
			.filter((line) => "i" in line);
		return lines.toSorted((a, b) => a.i - b.i).map(({ i: _i, ...said }) => said);
	};
}
/** When an answer was read, and its drill, which is sealed afresh for each. */
const EACH_ITS_OWN = new Set(["drill", "computedAt", "dataThrough", "durationMs"]);
const unsealed = (key: string, value: unknown): unknown =>
	EACH_ITS_OWN.has(key) ? "its own" : value;

/** A database whose one row says what it was asked. */
function echo() {
	const asked: string[] = [];
	const run: RunSql = async (sql, params) => {
		const statement = canonical([sql, params]);
		asked.push(statement);
		await setTimeout(0);
		return [[statement, 1]];
	};
	return { asked, run };
}

/** A database whose first `failing` reads fail, as a dropped connection does; the next one answers. */
function flaky(failing: number) {
	const asked: string[] = [];
	const run: RunSql = async (sql) => {
		asked.push(sql);
		const fails = asked.length <= failing;
		await setTimeout(0);
		if (fails) throw new Error("The connection dropped.");
		return [["open", 1]];
	};
	return { asked, run };
}

const isAnswered = (line: object) => "ok" in line && line.ok === true;

describe("a read that several tiles share", () => {
	it("runs once for each different query, and tells each tile what it is told alone", async () => {
		await assert(
			asyncProperty(
				array(nat({ max: POOL.length - 1 }), { minLength: 1, maxLength: 12 }),
				subarray(["status", "team"]),
				async (picked, refused) => {
					const queries = picked.flatMap((at) => POOL.slice(at, at + 1));
					const together = echo();
					const alone = echo();
					const all = picked.map((_, i) => i);
					const shared = await asking(queries, { refused, run: together.run })(all);
					const each = asking(queries, { refused, run: alone.run });
					expect(shared).toEqual((await Promise.all(all.map((i) => each([i])))).flat());

					const allowed = picked.filter(
						(at) => READS[at]?.every((field) => !refused.includes(field)) === true,
					);
					expect(together.asked).toHaveLength(new Set(allowed).size);
					expect(new Set(together.asked)).toEqual(new Set(alone.asked));
				},
			),
			{ numRuns: 60, seed: 20261226 },
		);
	});

	it("shares an answer, and never a failure", async () => {
		await assert(
			asyncProperty(integer({ min: 1, max: 7 }), nat({ max: 5 }), async (tiles, failing) => {
				const { asked, run } = flaky(failing);
				const queries = Array.from({ length: tiles }, () => by("task.status"));
				const said = await asking(queries, { run, concurrency: 6 })(queries.map((_, i) => i));
				// Each failure is one tile's, and all the others are given the one read that answered.
				const answered = said.filter((line) => isAnswered(line));
				expect(answered).toHaveLength(Math.max(tiles - failing, 0));
				expect(asked).toHaveLength(Math.min(failing + 1, tiles));
			}),
			{ numRuns: 60, seed: 20261227 },
		);
	});

	it("leaves a tile that joined it late the rest of its own time", async () => {
		// The first tile's read never comes back. The third asks the same, once the second is done.
		const asked: string[] = [];
		const run: RunSql = async (sql, params) => {
			asked.push(canonical([sql, params]));
			const took = [5000, 150, 0][asked.length - 1];
			await setTimeout(took, undefined, { ref: false });
			return [["open", 1]];
		};
		const tell = asking([by("task.status"), by("task.team"), by("task.status")], {
			deadlineMs: 400,
			run,
		});
		const [first, second, third] = await tell([0, 1, 2]);
		expect(first).toMatchObject({ ok: false, error: { code: "QUERY_TIMEOUT" } });
		expect(second).toMatchObject({ ok: true });
		expect(third).toMatchObject({ ok: true });
		expect(asked[2]).toBe(asked[0]);
		expect(asked).toHaveLength(3);
	});
});
