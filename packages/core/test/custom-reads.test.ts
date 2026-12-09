import { describe, expect, it } from "vitest";
import { tablesOf } from "../src/conformance/dataset";
import { memorySource } from "../src/conformance/memory/source";
import { exactOf, intOf } from "../src/engine/custom/cells";
import { type CustomSource, customReader, EngineError, readQuery } from "../src/engine/index";
import { primitive } from "../src/engine/shape";
import { defineModel, type WireQuery } from "../src/index";
import { type DataRow, evaluate } from "../src/oracle/index";
import { wholeMicros } from "../src/time/instant";

/**
 * How many reads a query asks of a custom source, and how many it has in flight at once: the
 * NaN count rides on the first level that reads every row, and independent levels (totals and
 * groups, the kept rows and Other's) are asked together. A query that reads an exact or time
 * column also asks, after its answer, one count of the values that do not read (`customUnread`).
 * Answers are checked by the laws.
 */
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		line: {
			table: "line",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: {
				count: { kind: "count", merge: "sum" },
				amount: {
					kind: "sum",
					of: "amount",
					numeric: { scale: 2, stored: "decimal" },
					merge: "sum",
				},
			},
			dimensions: {
				team: { kind: "string", column: "team", collation: "ci" },
				status: { kind: "string", column: "status", collation: "binary" },
			},
		},
	},
});

const rows: DataRow[] = [
	{ id: "a", org_id: "o1", team: "Red", status: "open", amount: "1.50" },
	{ id: "b", org_id: "o1", team: "red", status: "done", amount: "2.00" },
	{ id: "c", org_id: "o1", team: "Blue", status: "open", amount: "4.25" },
	{ id: "g", org_id: "o1", team: "Gold", status: "late", amount: "0.25" },
	{ id: "h", org_id: "o1", team: "Gold", status: "void", amount: null },
	{ id: "d", org_id: "o2", team: "Blue", status: "open", amount: "NaN" },
	{ id: "e", org_id: "o2", team: "Blue", status: "done", amount: "1.00" },
	{ id: "f", org_id: "o2", team: "Blue", status: "late", amount: "2.00" },
];

const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
const NOW = new Date("2026-11-11T00:00:00Z");
const context = { signal: new AbortController().signal, deadline: Number.POSITIVE_INFINITY };

/** The memory source, each read answered on a later turn, its reads counted. */
function counting(): { source: CustomSource; reads: number; most: number } {
	const memory = memorySource(tablesOf(model, { line: rows }));
	const seen = { reads: 0, most: 0, open: 0 };
	const source: CustomSource = {
		kind: "custom",
		answer: async (request, ctx) => {
			seen.reads++;
			seen.open++;
			seen.most = Math.max(seen.most, seen.open);
			await new Promise((resolve) => {
				setTimeout(resolve, 1);
			});
			seen.open--;
			return memory.answer(request, ctx);
		},
	};
	return Object.assign(seen, { source });
}

async function reads(query: WireQuery, org = "o1") {
	const seen = counting();
	const principal = { channel: "user" as const, viewer: { id: "u1", tenant: { org } } };
	const input = { model, query, principal, now: NOW, calendar };
	const { answer } = await readQuery(input, customReader(seen.source, context));
	const { columns: _columns, ...expected } = evaluate({ ...input, data: { line: rows } });
	expect(answer).toEqual(expected);
	return { reads: seen.reads, most: seen.most };
}

const q = (measures: string[], more: Partial<WireQuery> = {}): WireQuery => ({
	kind: "aggregate",
	source: "line",
	measures: measures.map((measure, i) => ({ id: `m${i + 1}` as const, measure })),
	...more,
});

describe("the reads a query asks of a custom source", () => {
	it("counts NaN in the first level that reads every row, not a read of its own", async () => {
		expect(await reads(q(["line.amount"]))).toEqual({ reads: 2, most: 1 });
	});

	it("still refuses a NaN that read counts", async () => {
		await expect(reads(q(["line.amount"]), "o2")).rejects.toMatchObject({
			code: "NUMERIC_STORAGE",
		});
		await expect(reads(q(["line.amount"]), "o2")).rejects.toThrow(EngineError);
	});

	it("still refuses a NaN in a group a limit leaves out", async () => {
		const query = q(["line.amount"], {
			dimensions: [{ id: "d1", member: "line.status" }],
			limit: 1,
			order: [{ by: "d1", dir: "asc" }],
		});
		await expect(reads(query, "o2")).rejects.toMatchObject({ code: "NUMERIC_STORAGE" });
	});

	it("asks for the totals and the groups at once", async () => {
		const query = q(["line.amount"], {
			dimensions: [{ id: "d1", member: "line.team" }],
			limit: 1,
			other: true,
			total: true,
		});
		// The totals (counting NaN) and the groups beside them; Other is the total less the kept.
		expect(await reads(query)).toEqual({ reads: 3, most: 2 });
	});

	it("asks for the total beside the groups when Other is the total less the kept groups", async () => {
		const query = q(["line.amount", "line.count"], {
			dimensions: [{ id: "d1", member: "line.status" }],
			limit: 3,
			other: true,
		});
		// Other is void alone, whose amount is no value: its sum is null, not zero.
		expect(await reads(query)).toEqual({ reads: 3, most: 2 });
	});

	it("asks for a cut's kept rows and Other's at once", async () => {
		const query = q(["line.count"], {
			dimensions: [
				{ id: "d1", member: "line.team", limit: 1, other: true },
				{ id: "d2", member: "line.status" },
			],
		});
		// The ranking, then the kept rows and Other's together.
		expect(await reads(query)).toEqual({ reads: 3, most: 2 });
	});
});

describe("the tenant a custom read carries", () => {
	it("is the viewer's values of the model's keys only, never others the viewer carries", async () => {
		const memory = memorySource(tablesOf(model, { line: rows }));
		const seen: unknown[] = [];
		const source: CustomSource = {
			kind: "custom",
			answer: (request, ctx) => {
				seen.push(request.tenant);
				return memory.answer(request, ctx);
			},
		};
		const viewer = { id: "u1", tenant: { org: "o1", region: "eu" } };
		const input = {
			model,
			query: q(["line.count"]),
			principal: { channel: "user" as const, viewer },
			now: NOW,
			calendar,
		};
		await readQuery(input, customReader(source, context));
		expect(seen).toEqual([{ org: "o1" }]);
	});
});

describe("a malformed answer from a host or its driver", () => {
	it("is ANSWER_INVALID, naming the source, the read and the column it came in", async () => {
		const wrong: CustomSource = {
			kind: "custom",
			// One cell, as wide as asked, but not a count.
			answer: () => Promise.resolve([["not a number"]]),
		};
		const principal = { channel: "user" as const, viewer: { id: "u1", tenant: { org: "o1" } } };
		const query: WireQuery = {
			kind: "aggregate",
			source: "line",
			measures: [{ id: "m1", measure: "line.count" }],
		};
		const input = { model, query, principal, now: NOW, calendar };
		const refused = readQuery(input, customReader(wrong, context));
		await expect(refused).rejects.toBeInstanceOf(EngineError);
		await expect(refused).rejects.toMatchObject({
			code: "ANSWER_INVALID",
			message: expect.stringMatching(
				/^In its answer to a grouped read of "line": Column "line.count": /u,
			) as unknown,
		});
	});

	const principal = { channel: "user" as const, viewer: { id: "u1", tenant: { org: "o1" } } };
	const counted = (answered: unknown) => {
		// A host written without types: whatever it answers, the engine checks.
		const source = { kind: "custom", answer: () => Promise.resolve(answered) } as CustomSource;
		const query: WireQuery = {
			kind: "aggregate",
			source: "line",
			measures: [{ id: "m1", measure: "line.count" }],
		};
		return readQuery(
			{ model, query, principal, now: NOW, calendar },
			customReader(source, context),
		);
	};

	it.each([
		["no count", [[null]], 'Column "line.count": .* answered null where a whole number'],
		["a NaN count", [[Number.NaN]], 'Column "line.count": .* answered NaN where'],
		["a missing count", [[]], "a row that does not have 1 cells"],
		["nothing (a forgotten return)", undefined, "with undefined, not a list of rows"],
		["null", null, "with null, not a list of rows"],
		["text", "nope", 'with "nope", not a list of rows'],
		["a number", 3, "with 3, not a list of rows"],
		["an object of rows", { rows: [[1]] }, "with an object, not a list of rows"],
		["a list of cells", [1], "with a list with a row that is not a list"],
	])("is ANSWER_INVALID for %s, saying what it was", async (_what, answered, message) => {
		await expect(counted(answered)).rejects.toMatchObject({
			code: "ANSWER_INVALID",
			message: expect.stringMatching(new RegExp(message, "u")) as unknown,
		});
	});

	it("refuses an object or a list in a number's place, never reading it as no value", () => {
		const invalid = expect.objectContaining({ code: "ANSWER_INVALID" }) as unknown;
		// SAFETY: a host written without types answers whatever it answers.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		for (const cell of [
			{ not: "a cell" },
			[1],
			{ t: "decimal" },
			{ v: "5" },
			{ t: "bogus", v: "5" },
		] as never[]) {
			expect(() => exactOf(cell, 2)).toThrow(invalid);
			expect(() => intOf(cell)).toThrow(invalid);
		}
		expect(exactOf({ t: "decimal", v: "1.5" }, 2)).toBe(150n);
		expect(exactOf(null, 2)).toBeNull();
	});

	it("names the column a driver's value came in", () => {
		const invalid = { code: "ANSWER_INVALID" };
		expect(() => primitive({}, "dimension 1")).toThrow(/^Column "dimension 1": /u);
		expect(() => primitive({}, "dimension 1")).toThrow(expect.objectContaining(invalid));
		expect(() => wholeMicros(1.5, "line.at")).toThrow(expect.objectContaining(invalid));
	});
});
