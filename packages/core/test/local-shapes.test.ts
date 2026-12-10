import { describe, expect, it } from "vitest";
import { memorySource } from "../src/conformance/memory/source";
import { type Slice, sliceRows } from "../src/local/slice";
import { WRITTEN_FILTER_LIMITS, writtenProblem } from "../src/query/picks";
import type { ResultColumn } from "../src/result/types";
import { rowsInColumns } from "../src/result/whole";
import { answerSchemas } from "../src/schema/answers";
import { picksSchema } from "../src/schema/picks";

// The small rules local answers lean on: a viewer's own filter holds values within its limits,
// a group's identity cannot be forged by the text of a value, a whole's rows read by the
// answer's columns, and a slices answer is checked before a client reads it.

const leaf = { member: "t.status", op: "equals", values: ["done"] } as const;

describe("a filter a viewer writes", () => {
	it("holds values only", () => {
		expect(writtenProblem("where", { t: leaf })).toBeUndefined();
		const viewer = { member: "t.owner", op: "equals", viewer: "id" } as const;
		expect(writtenProblem("where", { t: { any: [leaf, { not: viewer }] } })).toMatch(
			/values only/u,
		);
	});

	it("stays within its limits", () => {
		let deep: object = leaf;
		for (let i = 0; i < WRITTEN_FILTER_LIMITS.depth; i++) deep = { not: deep };
		expect(writtenProblem("where", { t: deep as typeof leaf })).toMatch(/deeper/u);
		const many = { all: Array.from({ length: WRITTEN_FILTER_LIMITS.conditions + 1 }, () => leaf) };
		expect(writtenProblem("where", { t: many })).toMatch(/conditions/u);
		const sources = Object.fromEntries(
			Array.from({ length: WRITTEN_FILTER_LIMITS.sources + 1 }, (_, i) => [`s${String(i)}`, leaf]),
		);
		expect(writtenProblem("where", sources)).toMatch(/sources/u);
	});

	it("is refused by its shape before it is read, however deep it nests", () => {
		let deep: unknown = leaf;
		for (let i = 0; i < 100_000; i++) deep = { not: deep };
		const sent = { where: { bySource: { t: deep } } };
		const read = picksSchema.safeParse(sent);
		expect(read.success).toBe(false);
		expect(read.error?.issues[0]?.message).toMatch(/deeper/u);
		const fine = picksSchema.safeParse({ where: { bySource: { t: { not: leaf } } } });
		expect(fine.success).toBe(true);
		// Within the limits, however it is grouped: 200 negated conditions in two groups.
		const half = { any: Array.from({ length: 100 }, () => ({ not: leaf })) };
		expect(
			picksSchema.safeParse({ where: { bySource: { t: { all: [half, half] } } } }).success,
		).toBe(true);
	});
});

describe("the memory source's groups", () => {
	it("are told apart whatever their values' text holds", async () => {
		const rows = [
			{ id: 1, a: "x", b: "y\u0000string:z" },
			{ id: 2, a: "x\u0000string:y", b: "z" },
		];
		const source = memorySource({ t: rows });
		const read = {
			source: { name: "t", table: "t" },
			where: { all: [] },
			dimensions: ["a", "b"].map((column) => ({
				member: `t.${column}`,
				value: { kind: "string", column, collation: "binary" },
			})),
			measures: [{ kind: "count" }],
			calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
		};
		const context = { signal: new AbortController().signal, deadline: Number.POSITIVE_INFINITY };
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the least read a source answers
		const answered = await source.answer(
			read as unknown as Parameters<typeof source.answer>[0],
			context,
		);
		expect(answered).toHaveLength(2);
	});
});

describe("a result's rows by its columns", () => {
	it("put the time column back in a whole's rows, so a field is at one place in every set", () => {
		const columns: ResultColumn[] = [
			{ id: "t", role: "time", label: "Day", type: "time" },
			{ id: "d1", role: "dimension", label: "Team", type: "string", member: "t.team" },
			{ id: "m1", role: "measure", label: "N", type: "int" },
		];
		const sets = rowsInColumns({
			columns,
			rows: [["2026-11-01", "a", 1]],
			whole: { rows: [["b", 2]] },
		});
		expect(sets.map((rows) => rows.map((row) => row[1]))).toEqual([["a"], [], ["b"], []]);
	});
});

describe("a slices answer", () => {
	const valid = {
		slices: [],
		tiles: [{ widgetId: "w", unfit: "measure" }],
		model: { version: 1, sources: {} },
		calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
		now: "2026-11-01T00:00:00.000Z",
		maxRows: 5000,
		filterable: [],
	};
	const schema = answerSchemas["/dashboards/slices"];

	it("is read when it holds what a client needs", () => {
		expect(schema.safeParse(valid).success).toBe(true);
	});

	it("is refused with a model of no sources, a reason a client does not know, or no row cap", () => {
		for (const wrong of [
			{ ...valid, model: { version: 1, sources: null } },
			{ ...valid, tiles: [{ widgetId: "w", unfit: "because" }] },
			{ ...valid, maxRows: undefined },
			{ ...valid, filterable: undefined },
		])
			expect(schema.safeParse(wrong).success).toBe(false);
	});
});

describe("a slice's rows", () => {
	const slice: Slice = {
		source: "t",
		clock: "t.createdAt",
		fields: ["t.status"],
		columns: [{ measure: "t.count" }],
		range: { from: "2026-11-01T00:00:00Z", to: "2026-11-03T00:00:00Z" },
	};
	const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
	const count = { t: "int", v: "1" } as const;

	it("are read when every row is one of the slice's", () => {
		const rows = sliceRows(slice, { rows: [["2026-11-01", "done", count]] }, calendar);
		expect(rows?.rows).toEqual([
			{ k: 0, t: Date.parse("2026-11-01T00:00:00Z"), f0: "done", c0: "1" },
		]);
	});

	it.each([
		["a row of another width", [["2026-11-01", "done"]]],
		["a day the calendar does not read", [["not a day", "done", count]]],
		["no day", [[null, "done", count]]],
	])("are refused whole with %s", (_, rows) => {
		expect(sliceRows(slice, { rows }, calendar)).toBeUndefined();
	});
});
