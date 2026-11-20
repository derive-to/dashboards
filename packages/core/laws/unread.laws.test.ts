import type { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { runQuery } from "../src/engine/index";
import { defineModel, formatTextTime, INSTANTS, type WireQuery } from "../src/index";
import type { DataRow } from "../src/oracle/index";
import { customAnswer, oracleAnswer } from "./custom-engine";

// One reader for every stored time value (`time/stored.ts`): the oracle, the reference memory
// source and the SQL engine leave out exactly the same values and count them by column, so no
// value drops out of an answer silently. The texts cover the whole documented range, years 1
// to 9999, every separator (RFC 3339's lower-case `t` and `z` too), fractions past the
// microsecond, Postgres's whole-hour offsets, and what is not a time at all.

const model = defineModel({
	version: 1,
	sources: {
		ev: {
			table: "ev",
			in: "main",
			key: ["id"],
			policy: "all",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				at: { kind: "time", column: "at", storage: "text_parseable" },
				team: { kind: "string", column: "team", collation: "binary" },
			},
		},
	},
});

const instant = fc.bigInt({ min: INSTANTS.from, max: INSTANTS.to - 1n });

/** A stored text: a time in one of the forms the grammar reads, or one it does not. */
const stored = fc.oneof(
	instant.map((t) => formatTextTime(t)),
	instant.map((t) => formatTextTime(t).replace("T", " ").replace(".000000Z", "+00")),
	instant.map((t) => formatTextTime(t).replace("Z", "-00:00")),
	instant.map((t) => formatTextTime(t).replace("T", "t").replace("Z", "z")),
	fc
		.tuple(instant, fc.stringMatching(/^\d{1,9}$/u))
		.map(([t, finer]) => formatTextTime(t).replace("Z", `${finer}+00`)),
	fc.constantFrom(
		"not a time",
		"2026-13-45T99:00:00Z",
		"2026-11-01T01:30:00",
		"2026-02-30T00:00:00Z",
		"0001-01-01T00:00:00+05:00",
		"9999-12-31T23:00:00-05:00",
		"2026-11-20 10:00:00+0530",
		"",
	),
);

const rows = fc.array(fc.tuple(stored, fc.constantFrom("red", "blue")), {
	minLength: 1,
	maxLength: 40,
});

const toData = (list: readonly (readonly [string, string])[]): Record<string, DataRow[]> => ({
	ev: list.map(([at, team], i) => ({ id: `e${i}`, at, team })),
});

const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
const principal = { channel: "user" as const, viewer: { id: "u1" } };
const NOW = new Date(Date.UTC(2026, 10, 20));

const queries: readonly WireQuery[] = [
	{
		kind: "aggregate",
		source: "ev",
		measures: [{ id: "m1", measure: "ev.count" }],
		time: { dimension: "ev.at", range: { from: INSTANTS.fromText, to: INSTANTS.toText } },
	},
	{
		kind: "aggregate",
		source: "ev",
		measures: [{ id: "m1", measure: "ev.count" }],
		dimensions: [{ id: "d1", member: "ev.team" }],
		time: { dimension: "ev.at", grain: "year", range: { from: "2026-01-01", to: "2300-01-01" } },
	},
];

const inputOf = (data: Record<string, DataRow[]>, query: WireQuery) => ({
	model,
	data,
	query,
	principal,
	now: NOW,
	calendar,
});

describe("a stored time value that does not read", () => {
	it("is left out and counted by its column, alike by the oracle and the memory source", async () => {
		await fc.assert(
			fc.asyncProperty(rows, fc.constantFrom(...queries), async (list, query) => {
				const input = inputOf(toData(list), query);
				expect(await customAnswer(input)).toEqual(oracleAnswer(input));
			}),
			{ numRuns: 300 },
		);
	});

	it("is counted once for each row, never zero, never dropped: every row is read or counted", () => {
		fc.assert(
			fc.property(rows, (list) => {
				const answer = oracleAnswer(inputOf(toData(list), queries[0] as WireQuery));
				if ("error" in answer) return false;
				const read = Number((answer.rows[0]?.[0] as { v: string } | undefined)?.v ?? 0);
				const unread = answer.unread?.[0]?.count ?? 0;
				return read + unread === list.length;
			}),
			{ numRuns: 300 },
		);
	});

	it("names the column and the count, as the warning the answer carries", () => {
		const data = toData([
			["2026-11-01T01:30:00Z", "red"],
			["not a time", "red"],
			["2026-13-45T99:00:00Z", "blue"],
			["yesterday", "blue"],
		]);
		const answer = oracleAnswer(inputOf(data, queries[0] as WireQuery));
		expect(answer).toEqual({
			rows: [[{ t: "int", v: "1" }]],
			unread: [{ source: "ev", column: "at", count: 3 }],
		});
	});
});

describe("the SQL engine on the same texts", () => {
	// One database of every form, and one query each: the generated runs above cover the rest.
	const list: [string, string][] = [
		["2026-11-20 10:00:00+00", "red"],
		["2026-11-20 10:00:00-08", "red"],
		["2300-06-15T12:00:00.000001Z", "red"],
		["2300-06-15T12:00:00.000000Z", "blue"],
		["9999-12-31T23:59:59.999999Z", "blue"],
		["0001-01-01T00:00:00Z", "blue"],
		["0001-01-01T00:00:00+05:00", "red"],
		["9999-12-31T23:00:00-05:00", "red"],
		["not a time", "blue"],
		["2026-02-30T00:00:00Z", "blue"],
		["2026-11-20 10:00:00+0530", "red"],
	];
	const data = toData(list);
	let db: PGlite;
	beforeAll(async () => {
		db = await fixtureDatabase(model, data);
	});
	afterAll(() => db.close());

	const ranges: [string, string][] = [
		[INSTANTS.fromText, INSTANTS.toText],
		["2300-06-15T12:00:00.000001Z", "2300-06-16T00:00:00Z"],
		["9999-01-01T00:00:00Z", INSTANTS.toText],
		["2026-11-20T00:00:00Z", "2026-11-21T00:00:00Z"],
	];

	it.each(ranges)(
		"answers [%s, %s) as the oracle does, its unread values counted",
		async (from, to) => {
			for (const grain of [undefined, "day", "year"] as const) {
				const query: WireQuery = {
					kind: "aggregate",
					source: "ev",
					measures: [{ id: "m1", measure: "ev.count" }],
					time: {
						dimension: "ev.at",
						...(grain === undefined ? {} : { grain }),
						range: { from, to },
					},
				};
				const input = inputOf(data, query);
				// oxlint-disable-next-line no-await-in-loop -- one session, one statement at a time
				const { answer } = await runQuery(input, session(db));
				expect(answer).toEqual(oracleAnswer(input));
			}
		},
	);

	it("counts a microsecond past 2255 and the last one of 9999 exactly, by hand", async () => {
		const at = (from: string, to: string, grain?: "year"): WireQuery => ({
			kind: "aggregate",
			source: "ev",
			measures: [{ id: "m1", measure: "ev.count" }],
			time: { dimension: "ev.at", ...(grain === undefined ? {} : { grain }), range: { from, to } },
		});
		// Only 2300-06-15T12:00:00.000001Z: the row a microsecond before is out.
		const day = at("2300-06-15T12:00:00.000001Z", "2300-06-16T00:00:00Z");
		// Only 9999-12-31T23:59:59.999999Z is in 9999, in its own year, not year 10000.
		const last = at("9999-01-01", INSTANTS.toText, "year");
		const unread = [{ source: "ev", column: "at", count: 5 }];
		for (const [query, expected] of [
			[day, [[{ t: "int", v: "1" }]]],
			[last, [["9999-01-01", { t: "int", v: "1" }]]],
		] as const) {
			const input = inputOf(data, query);
			expect(oracleAnswer(input)).toEqual({ rows: expected, unread });
			// oxlint-disable-next-line no-await-in-loop -- one session, one statement at a time
			expect((await runQuery(input, session(db))).answer).toEqual({ rows: expected, unread });
		}
	});
});
