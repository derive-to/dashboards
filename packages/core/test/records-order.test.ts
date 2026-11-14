import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { tablesOf } from "../src/conformance/dataset";
import { memorySource } from "../src/conformance/memory/source";
import { customReader, type Reader, readRecords, sqlReader } from "../src/engine/index";
import { defineModel, type ReadSession } from "../src/index";
import type { DataRow } from "../src/oracle/index";

/**
 * Records ordered by a `timestamptz` or `date` column are ordered by the column itself, so an
 * index on it serves the order; the order is the instants', as the reference source gives it,
 * ties and nulls included, on every page.
 */
type Order = readonly (readonly [string, "asc" | "desc"])[];

const modelOf = (order: Order) =>
	defineModel({
		version: 1,
		tenant: { keys: ["org"] },
		sources: {
			event: {
				table: "event",
				in: "main",
				key: ["id"],
				time: "at",
				tenant: { columns: { org: "org_id" } },
				policy: "all",
				records: { order, columns: ["at", "day", "kind"] },
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: {
					at: { kind: "time", column: "at", storage: "timestamptz" },
					day: { kind: "time", column: "day", storage: "date" },
					kind: { kind: "string", column: "kind", collation: "binary" },
				},
			},
		},
	});

const event = (id: string, at: string | null, day: string | null, kind: string): DataRow => ({
	id,
	org_id: "o1",
	at,
	day,
	kind,
});

const rows: DataRow[] = [
	event("e1", "2026-11-01T03:30:00Z", "2026-11-01", "a"),
	event("e2", "2026-11-01T05:30:00.000001Z", "2026-11-01", "b"),
	event("e3", "2026-11-01T05:30:00Z", null, "a"),
	event("e4", null, "2026-03-07", "b"),
	event("e5", "2026-03-08T07:30:00Z", "2026-03-08", "a"),
	event("e6", "2026-11-01T03:30:00Z", "2026-03-08", "b"),
	event("e7", null, null, "a"),
	event("e8", "1969-12-31T23:59:59.5Z", "1969-12-31", "b"),
];

const ORDERS: [string, Order][] = [
	["the instant, newest first", [["at", "desc"]]],
	["the instant, oldest first", [["at", "asc"]]],
	[
		"the day, then the instant",
		[
			["day", "desc"],
			["at", "asc"],
		],
	],
	[
		"a kind, then the day",
		[
			["kind", "asc"],
			["day", "asc"],
		],
	],
];

let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(modelOf([]), { event: rows });
});
afterAll(() => db.close());

const principal = { channel: "user" as const, viewer: { id: "u1", tenant: { org: "o1" } } };
const calendar = { timezone: "America/New_York", weekStart: 0, fiscalYearStartMonth: 1 } as const;
const context = { signal: new AbortController().signal, deadline: Number.POSITIVE_INFINITY };

const inputOf = (order: Order) => ({
	model: modelOf(order),
	query: {
		kind: "aggregate" as const,
		source: "event",
		measures: [{ id: "m1" as const, measure: "event.count" }],
	},
	principal,
	now: new Date("2026-11-11T00:00:00Z"),
	calendar,
});

/** Every page of `size` rows through `reader`, each after the last; and how many there were. */
async function pages(input: ReturnType<typeof inputOf>, size: number, reader: () => Reader) {
	const all: unknown[][] = [];
	let after: string | undefined;
	let count = 0;
	do {
		// oxlint-disable-next-line no-await-in-loop -- each page starts after the last one's last row
		const page = await readRecords(
			input,
			{ limit: size, ...(after === undefined ? {} : { after }) },
			reader(),
		);
		all.push(...page.rows);
		after = page.next;
		count += 1;
	} while (after !== undefined);
	return { rows: all, count };
}

describe("records ordered by an instant or a date", () => {
	it.each(ORDERS)("are in the reference source's order, page by page: %s", async (_n, order) => {
		const input = inputOf(order);
		const reference = memorySource(tablesOf(input.model, { event: rows }));
		const expected = await readRecords(input, { limit: 100 }, customReader(reference, context));
		const viaSql = () => sqlReader(session(db));
		const viaCustom = () => customReader(reference, context);
		for (const size of [1, 2, 3]) {
			// oxlint-disable-next-line no-await-in-loop -- one page size at a time
			const sql = await pages(input, size, viaSql);
			// oxlint-disable-next-line no-await-in-loop -- one page size at a time
			const custom = await pages(input, size, viaCustom);
			expect(sql.rows).toEqual(expected.rows);
			expect(custom.rows).toEqual(expected.rows);
			expect(sql.count).toBe(Math.ceil(rows.length / size));
		}
	});

	it("refuses a cursor no page gave", async () => {
		const read = (after: string) =>
			readRecords(inputOf([["at", "desc"]]), { limit: 2, after }, sqlReader(session(db)));
		await expect(read("not a cursor")).rejects.toMatchObject({ code: "CURSOR_INVALID" });
		await expect(read(btoa("[1]"))).rejects.toMatchObject({ code: "CURSOR_INVALID" });
	});

	it("start each page after the last by the column, so an index on it serves even a deep page", async () => {
		await db.exec("CREATE INDEX event_at ON event (at DESC NULLS LAST, id)");
		const texts: { text: string; params: readonly unknown[] }[] = [];
		const inner = session(db);
		const s: ReadSession = {
			run: (statement) => {
				texts.push(statement);
				return inner.run(statement);
			},
		};
		// Pages of 2: the third starts after e1 (an instant), past the instants into the nulls.
		await pages(inputOf([["at", "desc"]]), 2, () => sqlReader(s));
		await db.exec("SET enable_seqscan = off");
		const plans = await Promise.all(
			texts.map((t) => db.query<{ "QUERY PLAN": string }>(`EXPLAIN ${t.text}`, [...t.params])),
		);
		await db.exec("RESET enable_seqscan; DROP INDEX event_at");
		const each = plans.map((p) => p.rows.map((r) => r["QUERY PLAN"]).join("\n"));
		for (const plan of each) {
			expect(plan).toContain("event_at");
			expect(plan).not.toMatch(/^\s*->\s*Sort\b/mu);
			expect(plan).not.toContain("OFFSET");
		}
		// Every page after the first starts in the index at the last row, by an index condition.
		expect(each.slice(1).every((plan) => plan.includes("Index Cond"))).toBe(true);
		expect(texts.some((t) => t.text.includes("OFFSET"))).toBe(false);
	});
});
