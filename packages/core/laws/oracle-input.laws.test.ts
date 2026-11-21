import { describe, expect, it } from "vitest";
import { CASES, OWNER } from "../conformance/cases";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import type { WireQuery } from "../src/index";
import { evaluate, OracleError, type OracleInput } from "../src/oracle/index";
import { parseWireQuery } from "../src/schema/index";
import { deriveModel } from "../test/fixtures/derive-model";

/**
 * The oracle checks its query as `/query/run` does: the same schema, so a query the server
 * refuses with QUERY_INVALID the oracle refuses with QUERY_INVALID too, naming the same path,
 * and never answers it as an empty table or meets it as a TypeError from inside.
 */

const base = {
	model: deriveModel,
	principal: OWNER,
	now: new Date(Date.UTC(2026, 10, 11)),
	calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const,
	data: DERIVE_ROWS,
};

/** The oracle's refusal of a query given as anything (a host's JavaScript), or "answered". */
function oracleRefusal(query: unknown, more: Partial<Record<keyof OracleInput, unknown>> = {}) {
	try {
		// The oracle is called from JavaScript too: what it is given is not always a query.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		evaluate({ ...base, query, ...more } as OracleInput);
		return "answered";
	} catch (error) {
		return error instanceof OracleError ? `${error.code}: ${error.message}` : String(error);
	}
}

/** Ways a host's query goes wrong, each applied to every conformance query. */
const SPOILERS: [string, (q: WireQuery) => unknown][] = [
	["a grain that is not one", (q) => ({ ...q, time: { ...q.time, grain: "daily" } })],
	["an unknown key", (q) => ({ ...q, limt: 5 })],
	["no measures", (q) => ({ ...q, measures: [] })],
	["measures left out", ({ measures: _left, ...q }) => q],
	[
		"a measure id out of place",
		(q) => ({ ...q, measures: q.measures.map((m) => ({ ...m, id: "x1" })) }),
	],
	["a source that is a number", (q) => ({ ...q, source: 7 })],
	[
		"a range end that is no date",
		(q) => ({ ...q, time: { ...q.time, range: { from: "yesterday", to: "2026-01-01" } } }),
	],
];

const queries = CASES.filter((c) => c.fixture === undefined).map((c) => c.query);

describe("the oracle's query", () => {
	it("is a query the schema takes, in every conformance case", () => {
		expect(queries.filter((q) => !parseWireQuery(q).ok)).toEqual([]);
	});

	it.each(SPOILERS)(
		"with %s, is refused as /query/run refuses it, at the same path",
		(_name, spoil) => {
			const differ = queries.flatMap((query) => {
				const spoilt = spoil(query);
				const parsed = parseWireQuery(spoilt);
				const [first] = parsed.ok ? [] : parsed.issues;
				const want = first === undefined ? "answered" : `QUERY_INVALID: ${first.path.join(".")}`;
				const got = oracleRefusal(spoilt);
				return got.startsWith(want) ? [] : [{ query: query.source, want, got }];
			});
			expect(differ).toEqual([]);
		},
	);

	it("is refused with what to write when a field it needs is left out", () => {
		const [query] = queries;
		const { measures: _left, ...rest } = query ?? { measures: [] };
		expect(oracleRefusal(rest)).toBe(
			"QUERY_INVALID: measures: A query needs `measures`: a list of `{ id, measure }`.",
		);
	});

	it("is refused when a source's data is not a list of rows", () => {
		const [query] = queries;
		expect(oracleRefusal(query, { data: { ...DERIVE_ROWS, job: { rows: [] } } })).toMatch(
			/^QUERY_INVALID: data\.job: /u,
		);
	});

	it("is refused when a data key names no source of the model, so a typo never answers 0", () => {
		const [query] = queries;
		expect(oracleRefusal(query, { data: { ...DERIVE_ROWS, jobb: [] } })).toMatch(
			/^QUERY_INVALID: data\.jobb: /u,
		);
	});
});
