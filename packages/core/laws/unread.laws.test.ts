import type { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { postgres, runQuery } from "../src/engine/index";
import { sqlSelection } from "../src/engine/sql-reader";
import { defineModel, formatTextTime, type WireQuery } from "../src/index";
import type { DataRow } from "../src/oracle/index";
import { unreadWarnings } from "../src/result/index";
import { INSTANTS } from "../src/time/text-time";
import { customAnswer, oracleAnswer } from "./custom-engine";

// One reader for every stored time value (`time/stored.ts`): the oracle, the reference memory
// source and the SQL engine read exactly the same values as no value and count them by column, so no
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
	it("is read as no value and counted by its column, alike by the oracle and the memory source", async () => {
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
		// Read as no value, never said to be left out: their rows stay in the answer.
		const unread = "unread" in answer ? answer.unread : undefined;
		expect(unreadWarnings(unread)).toEqual([
			{
				code: "VALUE_UNREAD",
				message: '3 values of "ev.at" did not read as its storage and are read as no value.',
				path: ["ev", "at"],
			},
		]);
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

	it("a missing count is never evidence of complete coverage", async () => {
		const time = { dimension: "ev.at", range: { from: "2026-11-01", to: "2026-12-01" } };
		await expect(
			sqlSelection(
				{ model, principal, now: NOW, calendar, source: "ev", time },
				{ run: () => Promise.resolve({ rows: [] }) },
				postgres,
			),
		).rejects.toMatchObject({ code: "ANSWER_INVALID" });
	});
	it.each(ranges)("selecting [%s, %s) preserves every unread warning", async (from, to) => {
		const time = { dimension: "ev.at", range: { from, to } };
		const query: WireQuery = {
			source: "ev",
			kind: "aggregate",
			time,
			measures: [{ id: "m1", measure: "ev.count" }],
		};
		const selection = await sqlSelection(
			{ model, principal, now: NOW, calendar, source: "ev", time },
			session(db),
			postgres,
		);
		const oracle = oracleAnswer(inputOf(data, query));
		if ("error" in oracle) throw new Error(oracle.error);
		expect(selection.unread).toEqual(oracle.unread ?? []);
	});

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

describe("a stored exact value past the proven bound", () => {
	// The exact-sum bound (laws/exact.laws.test.ts) keeps every sum inside the limit only for
	// operands below 10^38 minor units. A larger one is no operand: every engine leaves it out
	// and counts it, so no sum can leave the bound and come back a silent null.
	const sum = (of: string | { col: string }, form: "decimal" | "minor_units", scale: number) =>
		({ kind: "sum", of, numeric: { stored: form, scale }, merge: "sum" }) as const;
	const exact = defineModel({
		version: 1,
		sources: {
			pay: {
				table: "pay",
				in: "main",
				key: ["id"],
				policy: "all",
				measures: {
					amount: sum("amount", "decimal", 2),
					whole: sum({ col: "amount" }, "decimal", 0),
					ratio: { kind: "ratio", numerator: "amount", denominator: "whole", merge: "none" },
					cents: sum("cents", "minor_units", 2),
					mills: sum("cents", "minor_units", 3),
					decimal: sum("cents", "decimal", 2),
				},
				dimensions: { team: { kind: "string", column: "team", collation: "binary" } },
			},
		},
	});
	const big = (digits: number) => `1${"0".repeat(digits)}`;
	const values: [string, string][] = [
		["12.00", "1200"],
		["3.00", "300"],
		[big(35), big(37)],
		[`-${big(35)}.99`, `-${big(37)}`],
		[big(36), big(38)],
		[`-${big(36)}`, `-${big(38)}`],
		[big(101), big(101)],
		["1.005", "1.5"],
	];
	const data = {
		pay: values.map(([amount, cents], i) => ({
			id: `p${i}`,
			team: i % 2 === 0 ? "red" : "blue",
			amount,
			cents,
		})),
	};
	const asked: WireQuery[] = [
		{ kind: "aggregate", source: "pay", measures: [{ id: "m1", measure: "pay.amount" }] },
		{
			kind: "aggregate",
			source: "pay",
			measures: [
				{ id: "m1", measure: "pay.amount" },
				{ id: "m2", measure: "pay.cents" },
			],
			dimensions: [{ id: "d1", member: "pay.team" }],
		},
	];
	const input = (query: WireQuery) => ({ ...inputOf(data, query), model: exact });
	const reading = (...names: string[]) =>
		input({
			kind: "aggregate",
			source: "pay",
			measures: names.map((name, i) => ({ id: `m${i + 1}`, measure: `pay.${name}` })),
		});
	let db: PGlite;
	beforeAll(async () => {
		db = await fixtureDatabase(exact, data);
	});
	afterAll(() => db.close());

	it("is read as no value and counted, alike by the oracle, the memory source and the SQL engine", async () => {
		for (const query of asked) {
			const oracle = oracleAnswer(input(query));
			// oxlint-disable-next-line no-await-in-loop -- one session, one statement at a time
			expect(await customAnswer(input(query))).toEqual(oracle);
			// oxlint-disable-next-line no-await-in-loop -- one session, one statement at a time
			expect((await runQuery(input(query), session(db))).answer).toEqual(oracle);
		}
	});

	it("leaves the values inside the bound summed exactly, by hand", () => {
		expect(oracleAnswer(input(asked[0] as WireQuery))).toEqual({
			rows: [[{ t: "decimal", v: "14.01" }]],
			unread: [{ source: "pay", column: "amount", count: 4 }],
		});
	});

	it("checks the amount before scaling a value at Postgres' maximum exponent", async () => {
		await db.exec("BEGIN; INSERT INTO pay(id, amount) VALUES ('extreme',1e131071::numeric)");
		try {
			expect((await runQuery(reading("amount"), session(db))).answer).toEqual({
				rows: [[{ t: "decimal", v: "14.01" }]],
				unread: [{ source: "pay", column: "amount", count: 5 }],
			});
		} finally {
			await db.exec("ROLLBACK");
		}
	});

	it.each([
		["amount", "whole"],
		["whole", "amount"],
		["cents", "decimal"],
		["decimal", "cents"],
		["ratio"],
	])("refuses conflicting readings of one column before reading rows (%#)", async (...names) => {
		const request = reading(...names);
		const unexpected = () => {
			throw new Error("The query reached the source.");
		};
		expect(oracleAnswer(request)).toEqual({ error: "QUERY_INVALID" });
		expect(oracleAnswer({ ...request, data: { pay: [] } })).toEqual({ error: "QUERY_INVALID" });
		expect(await customAnswer(request, { kind: "custom", answer: unexpected })).toEqual({
			error: "QUERY_INVALID",
		});
		await expect(runQuery(request, { run: unexpected })).rejects.toMatchObject({
			code: "QUERY_INVALID",
		});
	});

	it("counts each unread value once across repeated measures and scales of minor units", async () => {
		const request = reading("amount", "amount", "cents", "mills");
		const decimal = (v: string) => ({ t: "decimal", v });
		const expected = {
			rows: [[decimal("14.01"), decimal("14.01"), decimal("15.00"), decimal("1.500")]],
			unread: [
				{ source: "pay", column: "amount", count: 4 },
				{ source: "pay", column: "cents", count: 4 },
			],
		};
		expect(oracleAnswer(request)).toEqual(expected);
		expect(await customAnswer(request)).toEqual(expected);
		expect((await runQuery(request, session(db))).answer).toEqual(expected);
	});

	it("keeps conflicting readings private when the viewer cannot read the source", async () => {
		const pay = { ...exact.sources.pay, policy: { rules: [{ allow: "none" }] } } as const;
		const request = {
			...reading("amount", "whole"),
			model: defineModel({ version: 1, sources: { pay } }),
		};
		const expected = { rows: [], unreadable: true };
		expect(oracleAnswer(request)).toEqual(expected);
		expect(await customAnswer(request)).toEqual(expected);
		expect((await runQuery(request, session(db))).answer).toEqual(expected);
	});
});

describe("a fractional epoch", () => {
	// One rounding (`time/stored.ts`): the shortest digits, to the microsecond, half away from
	// zero. The SQL engine rounds the same digits, so a range ending at a half microsecond counts
	// the same rows in both; truncating, flooring or rounding half up each moves a row.
	const epoch = defineModel({
		version: 1,
		sources: {
			ev: {
				table: "ev",
				in: "main",
				key: ["id"],
				policy: "all",
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: { at: { kind: "time", column: "at", storage: "epoch_s" } },
			},
		},
	});
	const seconds = [-5e-7, 5e-7, -1.5e-6, 1.5e-6, -4e-7, 1.2345675, 1_700_000_000.123_457];
	const data = { ev: seconds.map((at, i) => ({ id: `e${i}`, at })) };
	let db: PGlite;
	beforeAll(async () => {
		db = await fixtureDatabase(epoch, data);
	});
	afterAll(() => db.close());

	// Each range is one microsecond and holds exactly one of the values. The last needs all 16
	// digits of its value, more than Postgres keeps casting a double straight to numeric.
	const ranges: [string, string, number][] = [
		["1969-12-31T23:59:59.999999Z", "1970-01-01T00:00:00Z", 1],
		["1970-01-01T00:00:00.000001Z", "1970-01-01T00:00:00.000002Z", 1],
		["1969-12-31T23:59:59.999998Z", "1969-12-31T23:59:59.999999Z", 1],
		["1970-01-01T00:00:00.000002Z", "1970-01-01T00:00:00.000003Z", 1],
		["1970-01-01T00:00:00Z", "1970-01-01T00:00:00.000001Z", 1],
		["1970-01-01T00:00:01.234568Z", "1970-01-01T00:00:01.234569Z", 1],
		["2023-11-14T22:13:20.123457Z", "2023-11-14T22:13:20.123458Z", 1],
	];

	it.each(ranges)("reads [%s, %s) alike in the oracle and the SQL engine", async (from, to, n) => {
		const query: WireQuery = {
			kind: "aggregate",
			source: "ev",
			measures: [{ id: "m1", measure: "ev.count" }],
			time: { dimension: "ev.at", range: { from, to } },
		};
		const input = { ...inputOf(data, query), model: epoch };
		const expected = { rows: [[{ t: "int", v: String(n) }]] };
		expect(oracleAnswer(input)).toEqual(expected);
		expect((await runQuery(input, session(db))).answer).toEqual(expected);
	});
});

describe("comparison coverage", () => {
	const amounts = defineModel({
		version: 1,
		sources: {
			pay: {
				table: "pay",
				in: "main",
				key: ["id"],
				policy: "all",
				measures: {
					cost: { kind: "sum", of: "cost", numeric: { stored: "decimal", scale: 2 }, merge: "sum" },
					cents: {
						kind: "sum",
						of: "cost",
						numeric: { stored: "minor_units", scale: 2 },
						merge: "sum",
					},
				},
				dimensions: {
					at: { kind: "time", column: "at", storage: "date" },
					team: { kind: "string", column: "team", collation: "binary" },
				},
			},
		},
	});
	const data = {
		pay: [
			{ id: "1", at: "2020-01-03", cost: "10", team: "A" },
			{ id: "2", at: "2020-01-09", cost: "3000.001", team: "B" },
			{ id: "3", at: "2020-02-02", cost: "25", team: "A" },
			{ id: "4", at: "2020-03-04", cost: "1.001", team: "B" },
			{ id: "5", at: "2020-04-04", cost: "33", team: "A" },
			{ id: "6", at: "2020-05-04", cost: null, team: "B" },
			{ id: "7", at: "2020-05-20", cost: "8", team: "B" },
		],
	};
	let db: PGlite;
	beforeAll(async () => {
		db = await fixtureDatabase(amounts, data);
	});
	afterAll(() => db.close());
	it("refuses a decimal NaN in a prior-only group even when only the top current group is shown", async () => {
		const amountRows = {
			pay: [
				{ id: "8", at: "2020-07-14", cost: Number.NaN, team: "A" },
				{ id: "9", at: "2020-08-22", cost: "25", team: "B" },
			],
		};
		const request = {
			...inputOf(amountRows, {
				kind: "aggregate",
				source: "pay",
				measures: [{ id: "m1", measure: "pay.cost" }],
				dimensions: [{ id: "d1", member: "pay.team", limit: 1 }],
				time: {
					dimension: "pay.at",
					range: { from: "2020-08-01", to: "2020-09-01" },
					compare: { back: 1, unit: "month" },
				},
			}),
			model: amounts,
		};
		const refusal = { error: "NUMERIC_STORAGE" };
		expect.soft(oracleAnswer(request)).toEqual(refusal);
		expect.soft(await customAnswer(request)).toEqual(refusal);
		await db.exec(
			"insert into pay (id,at,cost,team) values ('8','2020-07-14','NaN','A'),('9','2020-08-22',25,'B')",
		);
		await expect(runQuery(request, session(db))).rejects.toMatchObject({ code: refusal.error });
	});
	it.each([
		{ from: "2020-02-01", to: "2020-03-01", back: 1, count: 1 },
		{ from: "2020-03-01", to: "2020-05-01", back: 1, count: 1 },
		{ from: "2020-03-01", to: "2020-04-01", back: 2, count: 2 },
		{ from: "2020-05-01", to: "2020-06-01", back: 3, count: 0 },
	])(
		"counts a missing amount once across [$from, $to) and $back months earlier",
		async ({ from, to, back, count }) => {
			const time = {
				dimension: "pay.at",
				range: { from, to },
				grain: "month",
				whole: true,
				compare: { back, unit: "month" },
			} as const;
			const cases = [
				{ measure: "cost", dimensions: [{ id: "d1", member: "pay.team", limit: 1 }] },
				{ measure: "cost", dimensions: [{ id: "d1", member: "pay.team", limit: 1, other: true }] },
				{ measure: "cost", dimensions: [] },
				{ measure: "cents", dimensions: [{ id: "d1", member: "pay.team" }] },
			] as const;
			await Promise.all(
				cases.map(async ({ measure, dimensions }) => {
					const query: WireQuery = {
						kind: "aggregate",
						source: "pay",
						measures: [{ id: "m1", measure: `pay.${measure}` }],
						dimensions,
						time,
					};
					const request = { ...inputOf(data, query), model: amounts };
					const local = oracleAnswer(request);
					const [custom, sql] = await Promise.all([
						customAnswer(request),
						runQuery(request, session(db)),
					]);
					for (const answer of [local, custom, sql.answer]) {
						expect.soft(answer).toHaveProperty("compare.whole");
						expect
							.soft("unread" in answer ? answer.unread : [])
							.toEqual(count ? [{ source: "pay", column: "cost", count }] : []);
					}
				}),
			);
		},
	);
});
