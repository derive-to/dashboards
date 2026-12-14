import { PGlite } from "@electric-sql/pglite";
import { afterAll, expect, it } from "vitest";
import { session } from "../conformance/pglite";
import { runQuery } from "../src/engine/index";
import { defineModel } from "../src/index";

const db = new PGlite();
afterAll(() => db.close());
const common = {
	in: "main",
	key: ["id"],
	policy: "all",
	measures: { count: { kind: "count", merge: "sum" } },
} as const;
const prefix = "procurement_".repeat(6);
const dimension = { kind: "string", column: "name", collation: "binary" } as const;
const source = (name: string) => ({
	...common,
	sql: `SELECT 1 id, '${name}' AS name`,
	dimensions: { name: dimension },
});
const link = (to: string) => ({ to, on: [["person", "id"]], relationship: "many_to_one" }) as const;

it.each(["sources", "paths"])("long names do not merge two %s during execution", async (kind) => {
	const [origin, destination] =
		kind === "sources" ? ([prefix + "from", prefix + "to"] as const) : (["a", "b"] as const);
	const [left, right] =
		kind === "paths" ? ([prefix + "from", prefix + "to"] as const) : (["a", "b"] as const);
	const model = defineModel({
		version: 1,
		sources: {
			route: {
				...common,
				sql: "SELECT 10 id, 1 person",
				dimensions: {},
				joins: { [left]: link(origin), [right]: link(destination) },
			},
			[origin]: source("Here"),
			[destination]: source("There"),
		},
	});
	const { answer } = await runQuery(
		{
			model,
			query: {
				source: "route",
				kind: "aggregate",
				measures: [{ id: "m1", measure: "route.count" }],
				dimensions: [
					{ id: "d1", member: `route.${left}.name` },
					{ id: "d2", member: `route.${right}.name` },
				],
			},
			calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
			now: new Date(0),
			principal: { channel: "user", viewer: { id: "owner" } },
		},
		session(db),
	);
	expect(answer.rows).toEqual([["Here", "There", { t: "int", v: "1" }]]);
});
