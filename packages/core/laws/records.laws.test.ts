import type { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import { fixtureDatabase, session } from "../conformance/pglite";
import { postgres, readRecords, sqlReader } from "../src/engine/index";
import type { WireQuery } from "../src/index";
import { evaluate } from "../src/oracle/index";
import { deriveModel } from "../test/fixtures/derive-model";
import { calendar, locks, principal, query } from "./engine-queries";

/**
 * The records behind an answer are the rows the answer counted: for any filters, range,
 * viewer and locks, the number of records equals the oracle's count, and grouping the records
 * by a column gives the oracle's count for every group. Paging never repeats or skips a row.
 */

const NOW = new Date(Date.UTC(2026, 10, 11));
const ALL = { limit: 10_000 };

let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(deriveModel, DERIVE_ROWS);
});
afterAll(() => db.close());

/** The same rows as a generated query, counted by status: its filters and range, no grain, no cuts. */
const counted = query.map(
	(q): WireQuery => ({
		kind: "aggregate",
		source: "job",
		measures: [{ id: "m1", measure: "job.count" }],
		dimensions: [{ id: "d1", member: "job.status" }],
		fill: "none",
		...(q.filters === undefined ? {} : { filters: q.filters }),
		...(q.time === undefined ? {} : { time: { dimension: q.time.dimension, range: q.time.range } }),
	}),
);

type Input = Parameters<typeof evaluate>[0];
const inputOf = (
	q: WireQuery,
	p: Input["principal"],
	l: NonNullable<Input["locks"]>,
	c: Input["calendar"],
): Input => ({
	model: deriveModel,
	data: DERIVE_ROWS,
	query: q,
	principal: p,
	locks: l,
	now: NOW,
	calendar: c,
});

/** The oracle's count per status, as `status -> count`. */
function oracleCounts(input: Input): Map<unknown, number> {
	const count = (cell: unknown) =>
		Number(typeof cell === "object" && cell !== null && "v" in cell ? cell.v : cell);
	return new Map(evaluate(input).rows.map((row) => [row[0], count(row[1])]));
}

/** The records' count per status, read from the status column. */
async function recordCounts(input: Input): Promise<Map<unknown, number>> {
	const page = await readRecords(input, ALL, sqlReader(session(db), postgres));
	const at = page.columns.indexOf("job.status");
	const counts = new Map<unknown, number>();
	for (const row of page.rows) counts.set(row[at], (counts.get(row[at]) ?? 0) + 1);
	return counts;
}

/** Every page of `size` rows, read one after another until there is no next page. */
async function paged(input: Input, size: number) {
	const rows: unknown[] = [];
	let after: string | undefined;
	do {
		// oxlint-disable-next-line no-await-in-loop -- each page starts where the last one ended
		const page = await readRecords(
			input,
			{ limit: size, ...(after === undefined ? {} : { after }) },
			sqlReader(session(db), postgres),
		);
		rows.push(...page.rows);
		after = page.next;
	} while (after !== undefined);
	return rows;
}

describe("records", () => {
	it("are exactly the rows the answer counted, group by group", async () => {
		await fc.assert(
			fc.asyncProperty(counted, principal, locks, calendar, async (q, p, l, c) => {
				const input = inputOf(q, p, l, c);
				expect(await recordCounts(input)).toEqual(oracleCounts(input));
			}),
			{ numRuns: 150 },
		);
	}, 60_000);

	it("come out the same whatever the page size, with no row twice and none skipped", async () => {
		await fc.assert(
			fc.asyncProperty(
				counted,
				principal,
				locks,
				fc.integer({ min: 1, max: 7 }),
				async (q, p, l, size) => {
					const input = inputOf(q, p, l, {
						timezone: "UTC",
						weekStart: 1,
						fiscalYearStartMonth: 1,
					});
					const whole = await readRecords(input, ALL, sqlReader(session(db), postgres));
					expect(await paged(input, size)).toEqual(whole.rows);
				},
			),
			{ numRuns: 60 },
		);
	}, 60_000);
});
