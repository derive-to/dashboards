import type { Result } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";

/**
 * A query with `time.whole` answers its rows by bucket and, beside them, itself without its
 * grain (`whole`), read in the same session: each group over the whole range, then the total,
 * marked as rows are. In tenant a, the fixture has two tasks done (1 and 2 November) and one
 * open (3 November).
 */

const byDay = (more: object = {}) => ({
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
	dimensions: [{ id: "d1", member: "task.status" }],
	time: {
		dimension: "task.createdAt",
		grain: "day",
		range: { from: "2026-11-01T00:00:00Z", to: "2026-11-04T00:00:00Z" },
		compare: "previous_period",
		whole: true,
	},
	total: true,
	...more,
});

type Answer = Result & { error?: { code: string } };

async function run(query: object, options: object = {}) {
	const dash = deriveDashboards({ ...fixtureOptions().options, ...options });
	const { status, body } = await call("/query/run", "admin", { query }, { handler: dash.handler });
	// SAFETY: a 200 from /query/run is a Result; `answers.test.ts` checks it against the schema.
	return { status, answer: body as unknown as Answer };
}

const ALL = { mark: "all" };
/** A count as an answer writes it: exact, as text. */
const int = (n: number) => ({ t: "int", v: String(n) });

describe("an answer with its whole", () => {
	it("carries each group over the range and the total beside the rows by day, and counts the groups it returns", async () => {
		const range = { from: "2026-11-02T00:00:00Z", to: "2026-11-04T00:00:00Z" };
		const { status, answer } = await run(byDay({ time: { ...byDay().time, range } }));
		expect(status).toBe(200);
		// Done on the 2nd, open on the 3rd, and each day's total.
		expect(answer.rows).toHaveLength(4);
		expect(answer.whole).toEqual({
			rows: [
				["done", int(1)],
				["open", int(1)],
				[ALL, int(2)],
			],
		});
		// The two days before: the task done on the 1st, beside the groups the whole has.
		expect(answer.compare?.whole).toEqual({
			rows: [
				["done", int(1)],
				[ALL, int(1)],
			],
		});
		expect(answer.receipt.rowsReturned).toBe(2 + 2);
		expect(answer.status).toBe("complete");
	});

	it("keeps its whole complete when the row cap cuts the rows by day, and says the answer is cut", async () => {
		const { answer } = await run(byDay({ total: false }), { query: { maxRows: 2 } });
		expect(answer.rows).toHaveLength(2);
		expect(answer.whole).toEqual({
			rows: [
				["done", int(2)],
				["open", int(1)],
			],
		});
		expect(answer.status).toBe("truncated");
		expect(answer.receipt.warnings.map((w) => w.code)).toContain("ROW_CAP");
	});

	it("is refused without a grain", async () => {
		const { status, answer } = await run(
			byDay({
				time: {
					dimension: "task.createdAt",
					range: { from: "2026-11-01T00:00:00Z", to: "2026-11-04T00:00:00Z" },
					whole: true,
				},
			}),
		);
		expect(status).toBe(400);
		expect(answer.error?.code).toBe("QUERY_INVALID");
	});
});

describe("the result cache", () => {
	it("keys a query with its whole apart from the same query without it", async () => {
		const fixture = fixtureOptions();
		const dash = deriveDashboards({ ...fixture.options, cache: { ttl: 60 } });
		const ask = async (query: object) =>
			// SAFETY: a 200 from /query/run is a Result, as above.
			(await call("/query/run", "admin", { query }, { handler: dash.handler }))
				.body as unknown as Answer;
		const plain = byDay({ time: { ...byDay().time, whole: undefined } });
		const first = await ask(byDay());
		expect(first.receipt.cache).toBe("miss");
		// Sent as JSON is: a key held as undefined is not sent at all.
		const sent: unknown = JSON.parse(JSON.stringify(plain));
		const without = await ask(sent as object);
		expect(without.receipt.cache).toBe("miss");
		expect(without.whole).toBeUndefined();
		const again = await ask(byDay());
		expect(again.receipt.cache).toBe("hit");
		expect(again.whole).toEqual(first.whole);
	});
});
