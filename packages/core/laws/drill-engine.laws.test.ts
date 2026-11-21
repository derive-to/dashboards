import type { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { type Ran, runQuery } from "../src/engine/index";
import {
	defineModel,
	markedRows,
	markedWhole,
	type Principal,
	type ResultRows,
	resultColumns,
	type WireQuery,
	wholeAnswer,
} from "../src/index";
import { type DataRow, evaluate } from "../src/oracle/index";
import {
	breakdownQuery,
	composeDrill,
	countQuery,
	type Drawn,
	drillModel,
	population,
	rowSelection,
} from "../src/query/drill/internal";
import { withoutGrain } from "../src/query/fold";

/**
 * Postgres equals the oracle on a drill's reads that touch many groups: a Breakdown of the
 * change ranks every group in memory and reads the period before for all of them (a
 * restriction to many groups, written so the database can hash it,
 * nulls kept), and a searched Breakdown's Other, opened as a drill, counts the searched rows
 * left out on the engine as on the oracle.
 */

const model = drillModel(
	defineModel({
		version: 1,
		sources: {
			ev: {
				table: "ev",
				in: "main",
				key: ["id"],
				time: "at",
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: {
					who: { kind: "string", column: "who", collation: "binary" },
					name: { kind: "string", column: "name", collation: "ci" },
					n: { kind: "number", column: "n" },
					at: { kind: "time", column: "at", storage: "timestamptz" },
				},
			},
		},
	}),
);

const principal: Principal = { channel: "user", viewer: { id: "u1" } };
const calendar = { timezone: "UTC", weekStart: 1 as const, fiscalYearStartMonth: 1 };
const NOW = new Date(Date.UTC(2026, 10, 11));
const GROUPS = 192;

/** Many people across two weeks, some with no name or number, so groups and nulls are many. */
const ROWS: DataRow[] = Array.from({ length: 900 }, (_, i) => ({
	id: `e${i}`,
	who: i % 17 === 0 ? null : `p${(i * 7) % GROUPS}`,
	name: i % 13 === 0 ? null : `Name ${(i * 11) % 90}${i % 2 === 0 ? "a" : "B"}`,
	n: i % 5 === 0 ? null : (i * 3) % 40,
	at: new Date(
		Date.UTC(2026, 9, 28) + ((i * 37) % 14) * 86_400_000 + (i % 24) * 3_600_000,
	).toISOString(),
}));

let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(model, { ev: ROWS });
});
afterAll(() => db.close());

const input = (query: WireQuery) => ({
	model,
	data: { ev: ROWS },
	query,
	principal,
	now: NOW,
	calendar,
});
const rounded = (v: unknown): unknown =>
	JSON.parse(
		JSON.stringify(v, (_k, x: unknown) =>
			typeof x === "number" && !Number.isInteger(x) ? Number(x.toPrecision(9)) : x,
		),
	);
const oracleOf = (query: WireQuery) => {
	const { columns: _c, ...answer } = evaluate(input(query));
	return answer;
};
const engineRan = (query: WireQuery) => runQuery(input(query), session(db));
const engineOf = async (query: WireQuery) => (await engineRan(query)).answer;

const tile: WireQuery = {
	kind: "aggregate",
	source: "ev",
	measures: [{ id: "m1", measure: "ev.count" }],
	time: { dimension: "ev.at", range: { from: "2026-11-04", to: "2026-11-11" } },
};

describe("Postgres equals the oracle on a drill's many-group reads", () => {
	it("a Breakdown of the change, the period before read for every group, nulls kept", async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.constantFrom("ev.who", "ev.name", "ev.n"),
				fc.integer({ min: 1, max: 12 }),
				async (member, limit) => {
					const query = {
						...breakdownQuery(
							population(model, tile, { steps: [] }),
							member,
							{ steps: [] },
							{ compare: "previous_period" },
						),
						limit,
						total: true,
					};
					expect(rounded(await engineOf(query))).toEqual(rounded(oracleOf(query)));
				},
			),
			{ numRuns: 12 },
		);
	}, 60_000);

	it("a searched Breakdown's Other, drilled, counts the searched rows left out", async () => {
		await fc.assert(
			fc.asyncProperty(fc.constantFrom("a", "b", "name 1", "Name 2"), async (text) => {
				const drill = { steps: [] };
				const query = breakdownQuery(population(model, tile, drill), "ev.name", drill, {
					search: text,
				});
				const rows = markedRows(query, await engineOf(query));
				const other = rows.find((r) => JSON.stringify(r[0]) === '{"mark":"other"}');
				if (other === undefined) return;
				const picked = rowSelection(
					{
						columns: resultColumns(model, query),
						rows,
						calendar,
						limited: true,
						search: { member: "ev.name", text },
					},
					other,
				);
				if ("refused" in picked) throw new Error(picked.refused);
				const clock = { now: NOW, calendar, quantumSeconds: 60 };
				const set = composeDrill({
					model,
					query: tile,
					drill: { steps: picked.selection.steps },
					readable: () => true,
					clock,
				});
				const count = countQuery(set);
				const [engine] = (await engineOf(count)).rows;
				expect(engine?.[0]).toEqual(other[1]);
				expect(oracleOf(count).rows[0]?.[0]).toEqual(other[1]);
			}),
			{ numRuns: 4 },
		);
	}, 60_000);
});

/** A tile by week with its whole: grouped, maybe cut with Other, totalled, compared. */
const weekly = fc
	.record({
		member: fc.constantFrom("ev.who", "ev.name", "ev.n"),
		limit: fc.option(fc.integer({ min: 1, max: 8 }), { nil: undefined }),
		other: fc.boolean(),
		total: fc.boolean(),
		cut: fc.option(fc.integer({ min: 1, max: 5 }), { nil: undefined }),
		compare: fc.boolean(),
	})
	.map(
		(r): WireQuery => ({
			kind: "aggregate",
			source: "ev",
			measures: [{ id: "m1", measure: "ev.count" }],
			dimensions: [
				{
					id: "d1",
					member: r.member,
					...(r.cut === undefined ? {} : { limit: r.cut, other: true }),
				},
			],
			time: {
				dimension: "ev.at",
				grain: "week",
				range: { last: 2, unit: "week", includeCurrent: true },
				...(r.compare ? { compare: "previous_period" as const } : {}),
				whole: true,
			},
			...(r.limit === undefined ? {} : { limit: r.limit, other: r.other }),
			total: r.total,
		}),
	);

/** An engine's answer as a drill reads it: in `columns`, its `rows`, over `range`, with its cuts. */
function drawn(query: WireQuery, ran: Ran, rows: ResultRows, range = ran.range): Drawn {
	return {
		columns: resultColumns(model, query),
		rows,
		calendar,
		...(range === undefined ? {} : { range }),
		...(ran.cuts === undefined ? {} : { cuts: ran.cuts }),
		limited: query.limit !== undefined && query.other === true,
	};
}

/** What each row of a drawn answer opens: the rows behind it, from the tile `query`. */
function opened(query: WireQuery, answer: Drawn) {
	const clock = { now: NOW, calendar, quantumSeconds: 60 };
	return answer.rows.map((row) => {
		const picked = rowSelection(answer, row);
		if ("refused" in picked) return picked;
		const drill = { steps: picked.selection.steps };
		return composeDrill({ model, query, drill, readable: () => true, clock });
	});
}

describe("a whole row (rule 9)", () => {
	it("opens the rows its row in the answer without the grain opens, and so does the comparison's", async () => {
		await fc.assert(
			fc.asyncProperty(weekly, async (query) => {
				const fold = withoutGrain(query);
				const [ran, plain] = [await engineRan(query), await engineRan(fold)];
				const columns = resultColumns(model, query);
				const own = markedWhole(query, ran.answer.whole);
				const whole = wholeAnswer({ columns, whole: { rows: own ?? [] } });
				expect(whole?.columns).toEqual(resultColumns(model, fold));
				const rows = markedRows(fold, plain.answer);
				expect(opened(query, drawn(fold, ran, own ?? []))).toEqual(
					opened(fold, drawn(fold, plain, rows)),
				);
				const before = plain.answer.compare;
				if (before === undefined) return;
				const then = markedWhole(query, ran.answer.compare?.whole) ?? [];
				expect(opened(query, drawn(fold, ran, then, before.range))).toEqual(
					opened(fold, drawn(fold, plain, markedRows(fold, before), before.range)),
				);
			}),
			{ numRuns: 40 },
		);
	}, 60_000);
});
