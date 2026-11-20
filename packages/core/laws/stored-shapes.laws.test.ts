import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { defineModel, INSTANTS, type TimeStorage, type WireQuery } from "../src/index";
import type { DataRow } from "../src/oracle/index";
import { customAnswer, oracleAnswer } from "./custom-engine";

// Law (a stored value that does not read is counted, never dropped): every row a query reads is
// read, stored null, or counted unread by its column, and nothing else. Read + unread + null =
// all rows, for every shape a host's rows hold at run time, whatever their type says: text, a
// `Date` (an invalid one too, as mysql2 gives for a zero date), a number (NaN and the
// infinities too), a `bigint`, a boolean, an object, an array. The reference memory source and
// the oracle agree on every one.

const SHAPES: readonly unknown[] = [
	"2026-11-20T10:00:00Z",
	"2026-11-20 10:00:00+00",
	"2026-11-20",
	"2026-11-20 10:00:00",
	"not a time",
	"10000-01-01T00:00:00Z",
	"1795168800000",
	"",
	new Date("2026-11-20T10:00:00Z"),
	new Date(Number.NaN),
	1_795_168_800_000,
	1_795_168_800.5,
	Number.NaN,
	Number.POSITIVE_INFINITY,
	Number.NEGATIVE_INFINITY,
	1_795_168_800_000n,
	10n ** 30n,
	true,
	{},
	{ at: "2026-11-20T10:00:00Z" },
	["2026-11-20T10:00:00Z"],
	null,
	undefined,
];

const STORAGES: readonly TimeStorage[] = [
	"text_parseable",
	"timestamptz",
	"date",
	"epoch_ms",
	"epoch_s",
	{ timestamp: { zone: "UTC", ambiguous: "earlier", nonexistent: "exclude" } },
];

const modelOf = (storage: TimeStorage) =>
	defineModel({
		version: 1,
		sources: {
			ev: {
				table: "ev",
				in: "main",
				key: ["id"],
				policy: "all",
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: { at: { kind: "time", column: "at", storage } },
			},
		},
	});

const everything: WireQuery = {
	kind: "aggregate",
	source: "ev",
	measures: [{ id: "m1", measure: "ev.count" }],
	time: { dimension: "ev.at", range: { from: INSTANTS.fromText, to: INSTANTS.toText } },
};

function inputOf(storage: TimeStorage, values: readonly unknown[]) {
	// SAFETY: a host's rows are plain JavaScript at run time, so they may hold what `DataRow`
	// does not name (a `Date`, a `bigint`, an object); reading those is what this law checks.
	const rows = values.map((at, i) => ({ id: i, at }) as unknown as DataRow);
	return {
		model: modelOf(storage),
		data: { ev: rows },
		query: everything,
		principal: { channel: "user" as const, viewer: { id: "u1" } },
		now: new Date(Date.UTC(2026, 10, 21)),
		calendar: { timezone: "UTC", weekStart: 1 as const, fiscalYearStartMonth: 1 },
	};
}

/** Rows read, rows counted unread: from the answer, never from the rows. */
function tally(answer: Awaited<ReturnType<typeof customAnswer>>): [number, number] {
	if (!("rows" in answer)) return [Number.NaN, Number.NaN];
	const cell = answer.rows[0]?.[0];
	const read = typeof cell === "object" && cell !== null && "v" in cell ? Number(cell.v) : 0;
	return [read, "unread" in answer ? (answer.unread?.[0]?.count ?? 0) : 0];
}

describe("every stored shape", () => {
	it("is read, stored null or counted unread: read + unread + null = all rows", async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.constantFrom(...STORAGES),
				fc.array(fc.constantFrom(...SHAPES), { minLength: 1, maxLength: 12 }),
				async (storage, values) => {
					const input = inputOf(storage, values);
					const answer = await customAnswer(input);
					const [read, unread] = tally(answer);
					const nulls = values.filter((v) => v === null || v === undefined).length;
					expect(read + unread + nulls).toBe(values.length);
					expect(answer).toEqual(oracleAnswer(input));
				},
			),
			{ numRuns: 400 },
		);
	});

	it("counts an invalid Date unread in every storage, never as null", async () => {
		const wrong: string[] = [];
		for (const storage of STORAGES) {
			// oxlint-disable-next-line no-await-in-loop -- one storage at a time, in order
			const answer = await customAnswer(inputOf(storage, [new Date(Number.NaN)]));
			if (tally(answer)[1] !== 1) wrong.push(JSON.stringify(storage));
		}
		expect(wrong).toEqual([]);
	});
});
