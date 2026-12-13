import { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { session } from "../conformance/pglite";
import {
	EngineError,
	foldFunctionSql,
	readRecords,
	runQuery,
	sqlReader,
} from "../src/engine/index";
import { type BoundFilter, defineModel, type Sql, type WireQuery } from "../src/index";
import { evaluate, OracleError, type OracleInput } from "../src/oracle/index";

/**
 * A filter on a number dimension compares the column as a double, as the oracle compares
 * numbers. For an integer literal it also bounds the column in its own type (`engine/leaf.ts`),
 * so an index on it answers; the model does not say whether the column is an integer, a
 * decimal or a float, so the bound must hold for each. These draw rows of every such column,
 * values a double holds only roughly among them, and literals integer or not, small or huge.
 */
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		num: {
			table: "num",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				kind: { kind: "string", column: "kind", collation: "binary" },
				i: { kind: "number", column: "i" },
				b: { kind: "number", column: "b" },
				n: { kind: "number", column: "n" },
				f: { kind: "number", column: "f" },
				...exprDimensions(),
			},
		},
	},
});

/** `round` and `abs` of each number column, as model expressions. */
function exprDimensions() {
	const columns = ["i", "b", "n", "f"] as const;
	return Object.fromEntries(
		columns.flatMap((col) =>
			(["round", "abs"] as const).map((fn) => [
				`${fn}_${col}`,
				{ kind: "expr" as const, expr: { fn, args: [{ col }] }, type: "number" as const },
			]),
		),
	);
}

/** A stored value as the database is given it, and the double the oracle reads for it. */
type Stored = readonly [string, number] | null;

/** Each column's values: exact, at the edges of a double, and past them. */
const STORED: Record<"i" | "b" | "n" | "f", readonly Stored[]> = {
	i: [["7", 7], ["8", 8], ["6", 6], ["-7", -7], ["0", 0], ["2147483647", 2147483647], null],
	b: [
		["7", 7],
		["-1", -1],
		["9007199254740991", 9007199254740991],
		["9007199254740993", 9007199254740992],
		["9223372036854775807", 2 ** 63],
		null,
	],
	n: [
		["7", 7],
		["7.5", 7.5],
		["7.00000000000000000001", 7],
		["6.99999999999999999999", 7],
		["-0.5", -0.5],
		["123456789.123", 123456789.123],
		null,
	],
	f: [
		["7", 7],
		["7.5", 7.5],
		["-0", -0],
		["1e20", 1e20],
		["0.1", 0.1],
		["-7", -7],
		// Ties, and the values `floor(x + 0.5)` gets wrong: the sum is itself rounded.
		["2.5", 2.5],
		["-2.5", -2.5],
		["-0.5", -0.5],
		["0.49999999999999994", 0.49999999999999994],
		["-0.49999999999999994", -0.49999999999999994],
		["4503599627370497", 4503599627370497],
		["-4503599627370497", -4503599627370497],
		null,
	],
};

const LITERALS = [
	7, 7.0, 7.5, 1e20, -0, 6, 8, -7, 0, -1, 0.1, 2147483647, 9007199254740991, 9007199254740992,
	123456789.123,
];

const leaf: fc.Arbitrary<BoundFilter> = fc.record({
	member: fc.constantFrom("num.i", "num.b", "num.n", "num.f"),
	op: fc.constantFrom("equals", "notEquals", "in", "notIn", "gt", "gte", "lt", "lte", "between"),
	values: fc.array(fc.constantFrom(...LITERALS), { minLength: 1, maxLength: 3 }),
});

type Row = { kind: string } & Record<"i" | "b" | "n" | "f", Stored>;

const rowsOf: fc.Arbitrary<Row[]> = fc.array(
	fc.record({
		kind: fc.constantFrom("a", "b"),
		i: fc.constantFrom(...STORED.i),
		b: fc.constantFrom(...STORED.b),
		n: fc.constantFrom(...STORED.n),
		f: fc.constantFrom(...STORED.f),
	}),
	{ maxLength: 10 },
);

const queryOf = (filters: BoundFilter): WireQuery => ({
	kind: "aggregate",
	source: "num",
	measures: [{ id: "m1", measure: "num.count" }],
	dimensions: [{ id: "d1", member: "num.kind" }],
	filters,
});

const NOW = new Date(Date.UTC(2026, 10, 11));
const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
const principal = { channel: "user" as const, viewer: { id: "u1", tenant: { org: "o1" } } };

function oracle(input: OracleInput) {
	try {
		const { columns: _columns, ...answer } = evaluate(input);
		return answer;
	} catch (error) {
		if (error instanceof OracleError) return { error: error.code };
		throw error;
	}
}

async function engine(db: PGlite, input: OracleInput) {
	try {
		return (await runQuery(input, session(db))).answer;
	} catch (error) {
		if (error instanceof EngineError) return { error: error.code };
		throw error;
	}
}

/** Stores the rows in the database and gives them as the oracle reads them. */
async function load(rows: readonly Row[]) {
	await db.exec("DELETE FROM num");
	const data = rows.map((r, i) => ({
		id: `r${i}`,
		org_id: "o1",
		kind: r.kind,
		i: r.i?.[1] ?? null,
		b: r.b?.[1] ?? null,
		n: r.n?.[1] ?? null,
		f: r.f?.[1] ?? null,
	}));
	for (const [i, r] of rows.entries()) {
		// oxlint-disable-next-line no-await-in-loop -- rows are few
		await db.query("INSERT INTO num VALUES ($1, 'o1', $2, $3, $4, $5, $6)", [
			`r${i}`,
			r.kind,
			r.i?.[0] ?? null,
			r.b?.[0] ?? null,
			r.n?.[0] ?? null,
			r.f?.[0] ?? null,
		]);
	}
	return data;
}

let db: PGlite;
beforeAll(async () => {
	db = new PGlite();
	await db.exec(foldFunctionSql());
	await db.exec(`CREATE TABLE num (id text PRIMARY KEY, org_id text, kind text,
			i int, b bigint, n numeric(40, 20), f double precision);
		CREATE INDEX num_i ON num (i); CREATE INDEX num_b ON num (b);
		CREATE INDEX num_n ON num (n); CREATE INDEX num_f ON num (f);`);
});
afterAll(() => db.close());

/** The plans of every statement a query runs, as one text. */
async function plansOf(query: WireQuery): Promise<string> {
	const statements: Sql[] = [];
	const recording = {
		run: (statement: Sql) => {
			statements.push(statement);
			return session(db).run(statement);
		},
	};
	await runQuery({ model, query, principal, now: NOW, calendar }, recording);
	const plans = await Promise.all(
		statements.map((s) => db.query<{ "QUERY PLAN": string }>(`EXPLAIN ${s.text}`, [...s.params])),
	);
	return plans.flatMap((p) => p.rows.map((r) => r["QUERY PLAN"])).join("\n");
}

describe("A filter on a number dimension", () => {
	it("is answered by an index on the column, for an integer literal", async () => {
		await db.exec("SET enable_seqscan = off");
		for (const member of ["num.i", "num.b", "num.n", "num.f"]) {
			for (const filter of [
				{ member, op: "equals" as const, values: [7] },
				{ member, op: "between" as const, values: [6, 8] },
				{ member, op: "gte" as const, values: [-7] },
			]) {
				// oxlint-disable-next-line no-await-in-loop -- one filter at a time
				expect(await plansOf(queryOf(filter))).toContain(`num_${member.slice(4)}`);
			}
		}
		await db.exec("RESET enable_seqscan");
	});

	it("matches the rows the oracle reads, whatever the column's type and the literal", async () => {
		await fc.assert(
			fc.asyncProperty(rowsOf, leaf, async (rows, filter) => {
				const data = await load(rows);
				const input = {
					model,
					data: { num: data },
					query: queryOf(filter),
					principal,
					now: NOW,
					calendar,
				};
				expect(await engine(db, input)).toEqual(oracle(input));
			}),
			{ numRuns: 300 },
		);
	}, 60_000);
});

describe("A model expression's `round` and `abs`", () => {
	const member = fc.constantFrom(
		...["i", "b", "n", "f"].flatMap((col) => [`num.round_${col}`, `num.abs_${col}`]),
	);
	it("give the oracle's number, ties and the edges of a double among them", async () => {
		await fc.assert(
			fc.asyncProperty(rowsOf, member, async (rows, dimension) => {
				const data = await load(rows);
				const query: WireQuery = {
					kind: "aggregate",
					source: "num",
					measures: [{ id: "m1", measure: "num.count" }],
					dimensions: [{ id: "d1", member: dimension }],
					order: [{ by: "d1", dir: "asc" }],
				};
				const input = { model, data: { num: data }, query, principal, now: NOW, calendar };
				// As the wire sends them: -0 and 0 are one group, written 0.
				const wire = (answer: unknown) => JSON.parse(JSON.stringify(answer)) as unknown;
				expect(wire(await engine(db, input))).toEqual(wire(oracle(input)));
			}),
			{ numRuns: 300 },
		);
	}, 60_000);
});

describe("number dimensions in records", () => {
	const query: WireQuery = {
		kind: "aggregate",
		source: "num",
		measures: [{ id: "m1", measure: "num.count" }],
	};
	const input = { model, principal, now: NOW, calendar, query };

	it("keeps ordinary numeric cells as numbers and digits a double loses as text", async () => {
		const over = "7.00000000000000000001";
		const under = "6.99999999999999999999";
		const big = "-9007199254740993";
		const limit = "9007199254740992";
		await load([
			{ kind: "a", i: null, b: null, n: ["7.50", 7.5], f: null },
			{ kind: "b", i: null, b: [big, Number(big)], n: [over, 7], f: null },
			{ kind: "c", i: null, b: [limit, Number(limit)], n: [under, 7], f: null },
			{
				kind: "d",
				i: null,
				b: ["9007199254740991", Number.MAX_SAFE_INTEGER],
				n: ["-0.00000001", -1e-8],
				f: null,
			},
			{ kind: "e", i: null, b: null, n: [`-${over}`, -7], f: null },
		]);
		const page = await readRecords(
			input,
			{ limit: 5, shape: { columns: ["n", "b"] } },
			sqlReader(session(db)),
		);
		expect(page.rows).toEqual([
			[7.5, null],
			[over, big],
			[under, limit],
			[-1e-8, Number.MAX_SAFE_INTEGER],
			[`-${over}`, null],
		]);
	});

	it.each(["asc", "desc"] as const)(
		"keeps the stored digits and orders by them across %s pages",
		async (dir) => {
			const low = "123456789012345.12345678901230000000";
			const high = "123456789012345.12345678901240000000";
			const big = "9007199254740993";
			await load([
				{ kind: "a", i: ["8", 8], b: [big, Number(big)], n: [high, Number(high)], f: ["1.5", 1.5] },
				{ kind: "b", i: ["9", 9], b: null, n: [low, Number(low)], f: null },
				{ kind: "c", i: null, b: null, n: null, f: null },
			]);
			const shape = { columns: ["kind", "n", "b", "i", "f"], order: [["n", dir]] } as const;
			const read = (after?: string) =>
				readRecords(
					input,
					{ shape, limit: 1, ...(after === undefined ? {} : { after }) },
					sqlReader(session(db)),
				);
			const first = await read();
			const second = await read(first.next);
			const last = await read(second.next);
			const higher = ["a", high, big, 8, 1.5];
			const lower = ["b", low, null, 9, null];
			expect(first.rows).toEqual([dir === "asc" ? lower : higher]);
			expect(second.rows).toEqual([dir === "asc" ? higher : lower]);
			expect(last.rows).toEqual([["c", null, null, null, null]]);
			expect(last.next).toBeUndefined();
		},
	);
});

describe("decimal number dimensions", () => {
	const source = model.sources.num;
	const dimensions = {
		...source.dimensions,
		n: { kind: "number", column: "n", storage: "decimal" },
		b: { kind: "number", column: "b", storage: "decimal" },
	} as const;
	const num = { ...source, dimensions };
	const exact = { ...model, sources: { num } };
	const base = { model: exact, principal, now: NOW, calendar };
	const above = "1.000000000000000001";
	const below = "0.999999999999999999";
	const big = "9007199254740993";
	const row = (kind: string, value: string | null, id: string | null): Row => ({
		kind,
		i: null,
		f: null,
		n: value === null ? null : [value, Number(value)],
		b: id === null ? null : [id, Number(id)],
	});
	const rows = [
		row("a", "1", "1"),
		row("b", above, "9007199254740992"),
		row("c", below, big),
		row("d", "1.00", "2"),
		row("e", "2", "3"),
		row("f", null, null),
	];
	const read = async (filters: BoundFilter) => {
		const page = await readRecords(
			{ ...base, query: queryOf(filters) },
			{ shape: { columns: ["kind"] }, limit: 10 },
			sqlReader(session(db)),
		);
		return page.rows.map((r) => r[0]);
	};
	it.each([
		["equals", [1], ["a", "d"]],
		["notEquals", [1], ["b", "c", "e", "f"]],
		["in", [1, 2], ["a", "d", "e"]],
		["notIn", [1, 2], ["b", "c", "f"]],
		["gt", [1], ["b", "e"]],
		["gte", [1], ["a", "b", "d", "e"]],
		["lt", [1], ["c"]],
		["lte", [1], ["a", "c", "d"]],
		["between", [1, 2], ["a", "b", "d", "e"]],
		["equals", [above], ["b"]],
		["between", [below, above], ["a", "b", "c", "d"]],
		["set", [], ["a", "b", "c", "d", "e"]],
		["notSet", [], ["f"]],
	] as const)("compares %s against the stored digits %j", async (op, values, ids) => {
		await load(rows);
		expect(await read({ member: "num.n", op, values })).toEqual(ids);
	});
	it("accepts a bigint as digits", async () => {
		await load(rows);
		expect(await read({ member: "num.b", op: "equals", values: [big] })).toEqual(["c"]);
	});
	it.each([Number(big), "not a number", true])(
		"refuses an unsafe or invalid literal %j under negation",
		async (value) => {
			await expect(
				read({ member: "num.b", op: "notEquals", values: [value] }),
			).rejects.toMatchObject({ code: "QUERY_INVALID" });
		},
	);
	it("refuses reversed decimal bounds before evaluating them", async () => {
		await expect(
			read({ member: "num.n", op: "between", values: [above, below] }),
		).rejects.toMatchObject({ code: "QUERY_INVALID" });
	});
	it.each([{}, { limit: 2, other: true }] as const)(
		"never merges unrepresentable group keys %j",
		async (cut) => {
			await load(rows);
			const query: WireQuery = {
				...queryOf({ all: [] }),
				dimensions: [
					{ id: "d1", member: "num.n", ...cut },
					{ id: "d2", member: "num.kind", limit: 2 },
				],
			};
			await expect(runQuery({ ...base, query }, session(db))).rejects.toMatchObject({
				code: "QUERY_INVALID",
			});
		},
	);
	it("answers exact filters before grouping, including the cut and Other", async () => {
		const data = await load(rows);
		const query: WireQuery = {
			...queryOf({ member: "num.n", op: "in", values: [1, 2] }),
			dimensions: [
				{ id: "d1", member: "num.n", limit: 1, other: true },
				{ id: "d2", member: "num.kind", limit: 3 },
			],
		};
		const expected = data.filter((r) => ["a", "d", "e"].includes(r.kind));
		const actual = await runQuery({ ...base, query }, session(db));
		expect(actual.answer).toEqual(oracle({ ...base, query, data: { num: expected } }));
		expect(defineModel(exact)).toBe(exact);
	});
	it.each(["contains", "notContains", "startsWith"] as const)(
		"refuses a text operator %s on a decimal column",
		async (op) => {
			await expect(read({ member: "num.n", op, values: ["1"] })).rejects.toMatchObject({
				code: "QUERY_INVALID",
			});
		},
	);
	it.each([[], [1, 2]] as const)("refuses an ambiguous equality filter %#", async (...values) => {
		await expect(read({ member: "num.n", op: "equals", values })).rejects.toMatchObject({
			code: "QUERY_INVALID",
		});
	});
	it("keeps a physical numeric policy as strict as the dimension it reads", async () => {
		await load(rows);
		const policy = { rules: [{ allow: { column: "n", op: "equals", values: [1] } }] } as const;
		const guarded = defineModel({ ...exact, sources: { num: { ...num, policy } } });
		const page = await readRecords(
			{ ...base, model: guarded, query: queryOf({ all: [] }) },
			{ shape: { columns: ["kind"] }, limit: 10 },
			sqlReader(session(db)),
		);
		expect(page.rows).toEqual([["a"], ["d"]]);
	});
	it("puts the two sides of an exact bucket edge in their own groups", async () => {
		await load(rows);
		const band = { kind: "bucket", of: "n", edges: [1], labels: ["below", "above"] } as const;
		const bucketed = defineModel({
			...exact,
			sources: { num: { ...num, dimensions: { ...dimensions, band } } },
		});
		const query: WireQuery = {
			...queryOf({ all: [] }),
			dimensions: [{ id: "d1", member: "num.band" }],
			order: [{ by: "d1", dir: "asc" }],
		};
		const result = await runQuery({ ...base, model: bucketed, query }, session(db));
		expect(result.answer.rows).toEqual([
			["above", { t: "int", v: "4" }],
			["below", { t: "int", v: "1" }],
			[null, { t: "int", v: "1" }],
		]);
	});
});
