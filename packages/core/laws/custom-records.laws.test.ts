import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import { EngineError } from "../src/engine/index";
import type { WireQuery } from "../src/index";
import { evaluate, type OracleInput } from "../src/oracle/index";
import { deriveModel } from "../test/fixtures/derive-model";
import { customRecords, customSourceOf } from "./custom-engine";
import { calendar, locks, principal, query } from "./engine-queries";

/**
 * The records behind an answer, through a custom source, are the rows the answer counted:
 * for any filters, range, viewer and locks, grouping the records by a column gives the
 * oracle's count for every group, and paging never repeats or skips a row.
 */
const NOW = new Date(Date.UTC(2026, 10, 11));
const ALL = { limit: 10_000 };

/** The same rows as a generated query, counted by status: its filters and range, no grain. */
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

const inputs = fc.tuple(counted, principal, locks, calendar).map(
	([q, p, l, c]): OracleInput => ({
		model: deriveModel,
		data: DERIVE_ROWS,
		query: q,
		principal: p,
		locks: l,
		now: NOW,
		calendar: c,
	}),
);

const count = (cell: unknown) =>
	Number(typeof cell === "object" && cell !== null && "v" in cell ? cell.v : cell);

async function recordCounts(input: OracleInput): Promise<Map<unknown, number>> {
	const page = await customRecords(input, ALL);
	const at = page.columns.indexOf("job.status");
	const counts = new Map<unknown, number>();
	for (const row of page.rows) counts.set(row[at], (counts.get(row[at]) ?? 0) + 1);
	return counts;
}

async function paged(input: OracleInput, size: number) {
	const rows: unknown[] = [];
	let after: string | undefined;
	do {
		// oxlint-disable-next-line no-await-in-loop -- each page starts where the last one ended
		const page = await customRecords(input, {
			limit: size,
			...(after === undefined ? {} : { after }),
		});
		rows.push(...page.rows);
		after = page.next;
	} while (after !== undefined);
	return rows;
}

describe("records through a custom source", () => {
	it("are exactly the rows the answer counted, group by group", async () => {
		await fc.assert(
			fc.asyncProperty(inputs, async (input) => {
				const oracle = new Map(evaluate(input).rows.map((row) => [row[0], count(row[1])]));
				expect(await recordCounts(input)).toEqual(oracle);
			}),
			{ numRuns: 150 },
		);
	}, 60_000);

	it("come out the same whatever the page size, with no row twice and none skipped", async () => {
		await fc.assert(
			fc.asyncProperty(inputs, fc.integer({ min: 1, max: 7 }), async (input, size) => {
				const whole = await customRecords(input, ALL);
				expect(await paged(input, size)).toEqual(whole.rows);
			}),
			{ numRuns: 60 },
		);
	}, 60_000);

	it("are refused with a reason when the source serves no records", async () => {
		const [input] = fc.sample(inputs, { numRuns: 1, seed: 1 });
		if (input === undefined) throw new Error("No input was drawn.");
		const { records: _records, ...answerOnly } = customSourceOf(input);
		const refused = await customRecords(
			{
				...input,
				principal: {
					channel: "user",
					viewer: { id: "u1", tenant: { org: "o1" }, roles: ["owner"] },
				},
			},
			ALL,
			answerOnly,
		).catch((error: unknown) => error);
		expect(refused).toBeInstanceOf(EngineError);
		expect(refused).toMatchObject({ code: "RECORDS_UNAVAILABLE" });
	});
});
