import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { readRecords, sqlReader } from "../src/engine/index";
import type { ReadSession } from "../src/index";
import { evaluate } from "../src/oracle/index";
import {
	AT,
	byStatus,
	byTeam,
	calendar,
	events,
	model,
	NOW,
	principal,
	q,
	rows,
	single,
	statements,
} from "./fixtures/statements";

/**
 * How many statements a query that compares periods runs, and a records page after another:
 * both periods of a level in one statement, and a page by keyset, never by offset. Answers are
 * checked against the oracle by the laws (`engine-periods.laws`, `records.laws`); these pin the
 * shapes.
 */
let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(model, { line: rows });
});
afterAll(() => db.close());

describe("a query that compares periods", () => {
	it("reads only the groups of the period asked in the comparison period, in one statement", async () => {
		const query = q(["line.count"], {
			dimensions: [{ id: "d1", member: "line.status" }],
			// Open in November 3 and 4; open and done the two days before.
			time: {
				dimension: "line.at",
				range: { from: "2026-11-03T00:00:00Z", to: "2026-11-05T00:00:00Z" },
				compare: "previous_period",
			},
		});
		const { answer, texts } = await statements(db, query);
		const input = { model, data: { line: rows }, query, principal, now: NOW, calendar };
		const { columns: _columns, ...expected } = evaluate(input);
		expect(answer).toEqual(expected);
		expect(answer.compare?.rows).toEqual([["open", { t: "int", v: "1" }]]);
		// One statement reads both periods, the earlier one's rows of the groups the first keeps.
		expect(texts.map((t) => t.includes("bool_or("))).toEqual([true]);
	});

	it.each([
		[
			"a weekly total: both periods in one statement",
			q(["line.count"], { time: { ...AT, grain: "week", compare: "previous_period" } }),
		],
		[
			"an overview tile, the earlier period empty: both periods in one statement",
			q(["line.count", "line.avgScore"], { time: { ...AT, compare: "previous_year" } }),
		],
		[
			"a top N: the earlier period's rows of the kept groups with them",
			q(["line.count"], { ...byStatus, limit: 1, time: { ...AT, compare: "previous_period" } }),
		],
		[
			"a top N of a decimal sum: the earlier period's every group with them",
			q(["line.amount"], { ...byTeam, limit: 1, time: { ...AT, compare: "previous_period" } }),
		],
	])("reads %s", async (_name, query) => {
		const { answer, reads } = await statements(db, query);
		const input = { model, data: { line: rows }, query, principal, now: NOW, calendar };
		const { columns: _columns, ...oracle } = evaluate(input);
		expect(answer).toEqual(oracle);
		// One statement, which reads the fact once for both ranges.
		expect(reads).toEqual([1]);
	});
});

/** A session that counts the statements it runs, and keeps their text. */
function counted(on: PGlite) {
	const texts: string[] = [];
	const inner = session(on);
	const run: ReadSession["run"] = (statement) => {
		texts.push(statement.text);
		return inner.run(statement);
	};
	return { session: { run }, texts };
}

/** Every records page of 2 rows, each after the last: how many rows, and statements per page. */
async function pagesOf(on: PGlite, input: Parameters<typeof readRecords>[0]) {
	const { session: s, texts } = counted(on);
	const counts: number[] = [];
	let read = 0;
	let after: string | undefined;
	do {
		const before = texts.length;
		const ask = { limit: 2, ...(after === undefined ? {} : { after }) };
		// oxlint-disable-next-line no-await-in-loop -- each page starts after the last one
		const page = await readRecords(input, ask, sqlReader(s));
		counts.push(texts.length - before);
		read += page.rows.length;
		after = page.next;
	} while (after !== undefined);
	return { read, counts, texts };
}

describe("a records page after another", () => {
	it("starts after the last row by keyset: a full page in one statement, the last one past the nulls", async () => {
		const own = await fixtureDatabase(single, { event: events });
		const viewer = { channel: "user" as const, viewer: { id: "u1" } };
		const query = {
			kind: "aggregate" as const,
			source: "event",
			measures: [{ id: "m1" as const, measure: "event.count" }],
		};
		const input = { model: single, query, principal: viewer, now: NOW, calendar };
		const { read, counts, texts } = await pagesOf(own, input);
		await own.close();
		// By the key: a, b; then c, d, from past b; then f, the key's range short of a page, so
		// the rows where the key is null are read too.
		expect(read).toBe(events.length);
		expect(counts).toEqual([1, 1, 2]);
		expect(texts.some((t) => t.includes("OFFSET"))).toBe(false);
	});
});
