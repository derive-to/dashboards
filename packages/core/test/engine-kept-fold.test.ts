import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { runQuery } from "../src/engine/index";
import type { WireQuery } from "../src/index";
import { evaluate } from "../src/oracle/index";
import { calendar, model, NOW, principal, q, rows } from "./fixtures/statements";

let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(model, { line: rows });
});
afterAll(() => db.close());

/** The answer and every statement's text, for a query on the fixture rows. */
async function ran(query: WireQuery) {
	const texts: string[] = [];
	const inner = session(db);
	const input = { model, query, principal, now: NOW, calendar };
	const { answer } = await runQuery(input, {
		run: (statement) => {
			texts.push(statement.text);
			return inner.run(statement);
		},
	});
	const { columns: _columns, ...expected } = evaluate({ ...input, data: { line: rows } });
	return { answer, expected, texts };
}

const WHOLE_FOLD = 'derive_dashboards_fold("f"."team") =';

describe("a member without case, tested by value", () => {
	it("keeps a limited dimension's values without folding every row it keeps", async () => {
		const { answer, expected, texts } = await ran(
			q(["line.count"], {
				dimensions: [
					{ id: "d1", member: "line.team", limit: 1 },
					{ id: "d2", member: "line.status", other: true, limit: 1 },
				],
			}),
		);
		expect(answer).toEqual(expected);
		expect(texts.some((t) => t.includes("translate("))).toBe(true);
		expect(texts.filter((t) => t.includes(WHOLE_FOLD))).toEqual([]);
	});

	it("still compares the whole fold for a filter, which an index on it can answer", async () => {
		const filters = { member: "line.team", op: "in" as const, values: ["RED"] };
		const { answer, expected, texts } = await ran(q(["line.count"], { filters }));
		expect(answer).toEqual(expected);
		expect(texts.filter((t) => t.includes(WHOLE_FOLD))).toHaveLength(1);
	});
});
