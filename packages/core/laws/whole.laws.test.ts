import type { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import { OWNER } from "../conformance/helpers";
import { fixtureDatabase, session } from "../conformance/pglite";
import { EngineError, runQuery } from "../src/engine/index";
import {
	type Calendar,
	type Cell,
	canonical,
	type Grain,
	resultColumns,
	type WireQuery,
	wholeAnswer,
} from "../src/index";
import { evaluate, OracleError, type OracleInput } from "../src/oracle/index";
import { withoutGrain } from "../src/query/fold";
import { hasSegments } from "../src/query/segments";
import { parseWireQuery } from "../src/schema/query";
import { deriveModel } from "../test/fixtures/derive-model";
import { type Claim, type Fold, holds } from "./additive-claims";
import { accepted, aliasOf, MEASURES, type Split, splits } from "./additive-world";
import { calendar, locks, principal, query } from "./engine-queries";
import { calendarIn, ZONES } from "./time-setup";

/**
 * `time.whole`: a query with a grain also answers itself without its grain, beside its rows.
 * The whole of a query is defined as the answer of the same query without its grain, over the
 * same range (`query/fold.ts`), so these laws hold it to that definition on the oracle and on
 * Postgres, and to what follows from it: a measure that adds up has each group's buckets add
 * up to its whole row, partial buckets included; a group's whole does not depend on the grain,
 * the week start or the zone that cuts the buckets; the comparison's whole is the whole of the
 * comparison, cut to the groups the whole has; and `time.whole` without a grain is refused.
 * What a fold may read is the bound input's, unchanged: the tenant and policy laws run with
 * `time.whole` on (`engine.laws`, `engine-tenant.laws`, `untied-tenant.laws`).
 */

const NOW = new Date(Date.UTC(2026, 10, 11));
const UTC: Calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 };

type Rows = readonly (readonly Cell[])[];
type Levels = { rows: Rows; other?: Rows; totals?: Rows; segmentOther?: Rows };
type Answer = Levels & {
	whole?: Levels;
	compare?: Levels & { range: { from: string; to: string }; whole?: Levels };
	unreadable?: true;
};
type Outcome = Answer | { error: string };

let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(deriveModel, DERIVE_ROWS);
});
afterAll(() => db.close());

function rounded(value: unknown): unknown {
	if (typeof value === "number" && !Number.isInteger(value)) return Number(value.toPrecision(9));
	if (Array.isArray(value)) return value.map((v) => rounded(v));
	if (value !== null && typeof value === "object")
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rounded(v)]));
	return value;
}

function oracle(input: OracleInput): Outcome {
	try {
		return evaluate(input);
	} catch (error) {
		if (error instanceof OracleError) return { error: error.code };
		throw error;
	}
}

async function engine(input: OracleInput): Promise<Outcome> {
	try {
		return (await runQuery(input, session(db))).answer;
	} catch (error) {
		if (error instanceof EngineError) return { error: error.code };
		throw error;
	}
}

/** An answer's rows and folded rows: what its whole is, read as another query's answer. */
function levelsOf(answer: Levels): Levels {
	const { rows, other, totals, segmentOther } = answer;
	return {
		rows,
		...(other === undefined ? {} : { other }),
		...(totals === undefined ? {} : { totals }),
		...(segmentOther === undefined ? {} : { segmentOther }),
	};
}

/** The whole an answer to the query without its grain says the first has. */
const expectedWhole = (fold: Outcome): Outcome | Levels | undefined => {
	if ("error" in fold) return fold;
	return fold.unreadable === true ? undefined : levelsOf(fold);
};
const wholeOf = (answer: Outcome): Outcome | Levels | undefined =>
	"error" in answer ? answer : answer.whole;

/** Every generated query that has a grain, asking for its whole. */
const withWhole: fc.Arbitrary<WireQuery> = query
	.filter((q) => q.time?.grain !== undefined)
	.map((q) => (q.time === undefined ? q : { ...q, time: { ...q.time, whole: true as const } }));

const derive = (
	q: WireQuery,
	p: OracleInput["principal"],
	l: OracleInput["locks"],
	c: Calendar,
) => ({
	model: deriveModel,
	data: DERIVE_ROWS,
	query: q,
	principal: p,
	...(l === undefined ? {} : { locks: l }),
	now: NOW,
	calendar: c,
});

describe("the whole of a query (rule 1)", () => {
	it("is the answer of the same query without its grain, on the oracle and on Postgres, and the two agree", async () => {
		await fc.assert(
			fc.asyncProperty(withWhole, principal, locks, calendar, async (q, p, l, c) => {
				const input = derive(q, p, l, c);
				const folded = { ...input, query: withoutGrain(q) };
				const [own, fold] = [oracle(input), oracle(folded)];
				expect(wholeOf(own)).toEqual(expectedWhole(fold));
				const [ownSql, foldSql] = [await engine(input), await engine(folded)];
				expect(rounded(wholeOf(ownSql))).toEqual(rounded(expectedWhole(foldSql)));
				expect(rounded(wholeOf(ownSql))).toEqual(rounded(wholeOf(own)));
			}),
			{ numRuns: 200 },
		);
	}, 120_000);

	it("is absent when the query does not ask for it", () => {
		fc.assert(
			fc.property(query, principal, (q, p) => {
				if (q.time?.whole === true) return;
				const answer = oracle(derive(q, p, [], UTC));
				expect("whole" in answer).toBe(false);
			}),
			{ numRuns: 100 },
		);
	});

	it("is drawn in the columns of the query without its grain: its columns less the time column", () => {
		fc.assert(
			fc.property(withWhole, (q) => {
				const columns = resultColumns(deriveModel, q);
				const drawn = wholeAnswer({ columns, whole: { rows: [] } });
				expect(drawn?.columns).toEqual(resultColumns(deriveModel, withoutGrain(q)));
			}),
			{ numRuns: 200 },
		);
	});
});

/** The comparison's levels, without the range that is the answer's own. */
const compareLevels = (answer: Outcome): Outcome | Levels | undefined => {
	if ("error" in answer) return answer;
	return answer.compare === undefined ? undefined : levelsOf(answer.compare);
};

/** A comparison's levels cut to the groups the whole has, by their dimension cells. */
function cutTo(whole: Levels | undefined, levels: Levels, width: number): Levels {
	const keys = new Set((whole?.rows ?? []).map((row) => canonical(row.slice(0, width))));
	return { ...levels, rows: levels.rows.filter((row) => keys.has(canonical(row.slice(0, width)))) };
}

/**
 * The whole of a query's comparison, as another answer gives it. When the query without its
 * grain compares the same span (a relative range, or the year before), its comparison. Else
 * (an explicit range's period before, which a grain measures in buckets) the query over the
 * comparison span with neither grain nor comparison, cut to the groups the whole has: the
 * comparison query a dimension's own cut ranks again is not that, so it is left to rule 1.
 */
function expectedCompare(q: WireQuery, own: Answer, at: (q: WireQuery) => Outcome): unknown {
	const fold = at(withoutGrain(q));
	if ("error" in fold || own.compare === undefined) return "error" in fold ? fold : undefined;
	if (canonical(fold.compare?.range) === canonical(own.compare.range)) return compareLevels(fold);
	if (hasSegments(q) || q.time === undefined) return own.compare.whole;
	const { limit: _l, other: _o, ...base } = q;
	const span = { dimension: q.time.dimension, range: own.compare.range };
	const before = at({ ...base, time: span });
	if ("error" in before) return before;
	return cutTo(own.whole, levelsOf(before), (q.dimensions ?? []).length);
}

const compared: fc.Arbitrary<WireQuery> = fc
	.tuple(withWhole, fc.constantFrom("previous_period" as const, "previous_year" as const))
	.map(([q, compare]) =>
		q.time === undefined || q.time.compare !== undefined
			? q
			: { ...q, time: { ...q.time, compare } },
	);

describe("the comparison's whole (rule 4)", () => {
	it("is the whole of the comparison query, cut to the groups the whole has, on the oracle", () => {
		fc.assert(
			fc.property(compared, principal, locks, calendar, (q, p, l, c) => {
				const at = (asked: WireQuery) => oracle(derive(asked, p, l, c));
				const own = at(q);
				if ("error" in own || own.unreadable === true) return;
				expect(own.compare?.whole).toEqual(expectedCompare(q, own, at));
			}),
			{ numRuns: 300 },
		);
	});

	it("is the same on Postgres", async () => {
		await fc.assert(
			fc.asyncProperty(compared, principal, locks, calendar, async (q, p, l, c) => {
				const input = derive(q, p, l, c);
				const [own, sql] = [oracle(input), await engine(input)];
				if ("error" in own || "error" in sql) return;
				expect(rounded(sql.compare?.whole)).toEqual(rounded(own.compare?.whole));
			}),
			{ numRuns: 100 },
		);
	}, 120_000);
});

const GRAINS: readonly Grain[] = ["hour", "day", "week", "month", "quarter", "year"];
const anyCalendar = fc
	.tuple(
		fc.constantFrom(...ZONES),
		fc.constantFrom<0 | 1 | 6>(0, 1, 6),
		fc.integer({ min: 1, max: 12 }),
	)
	.map(([zone, week, fiscal]) => calendarIn(zone, week, fiscal));
const EXPLICIT = { from: "2026-11-01T07:30:00Z", to: "2026-11-09T16:00:00Z" };

/** A query over an explicit span of instants: one no calendar moves. */
const explicit: fc.Arbitrary<WireQuery> = withWhole.map((q) =>
	q.time === undefined ? q : { ...q, time: { ...q.time, range: EXPLICIT } },
);
const regrained = (q: WireQuery, grain: Grain): WireQuery =>
	q.time === undefined ? q : { ...q, time: { ...q.time, grain } };

describe("a group's whole (rule 3)", () => {
	it("does not depend on the grain, the week start, the fiscal year or the zone that cuts the buckets", async () => {
		await fc.assert(
			fc.asyncProperty(
				explicit,
				fc.constantFrom(...GRAINS),
				anyCalendar,
				principal,
				async (q, grain, c, p) => {
					const base = derive(q, p, [], UTC);
					const moved = derive(regrained(q, grain), p, [], c);
					expect(wholeOf(oracle(moved))).toEqual(wholeOf(oracle(base)));
					expect(rounded(wholeOf(await engine(moved)))).toEqual(
						rounded(wholeOf(await engine(base))),
					);
				},
			),
			{ numRuns: 100 },
		);
	}, 120_000);
});

/** A range whose first and last buckets are partial, each with rows in it (`additive-world`). */
const PARTIAL = { from: "2026-11-01T03:00:00Z", to: "2026-11-04T12:00:00Z" };

/** The split's grouped query by a grain over `PARTIAL`, with its whole and maybe its totals. */
function byGrain(split: Split, grain: Grain, total: boolean): WireQuery {
	const { calc: _calc, time: _time, ...rest } = split.whole;
	return {
		...rest,
		...(total ? { total } : {}),
		time: { dimension: "sale.at", grain, range: PARTIAL, whole: true },
	};
}

/** Each merging measure's column after the dimensions, and the merge its parts fold by. */
function merging(split: Split): { at: number; fold: Fold }[] {
	const drawn = split.measures.flatMap((m, i) =>
		m.def.merge === "none" ? [] : [{ alias: aliasOf(i), fold: m.def.merge }],
	);
	const all = [
		{ alias: "m1", fold: "sum" as const },
		{ alias: "m2", fold: "sum" as const },
		...drawn,
	];
	return all.map((m) => ({
		at: split.whole.measures.findIndex((e) => e.id === m.alias),
		fold: m.fold,
	}));
}

/** Each whole row's claim in each merging column, with the buckets of its group as parts. */
function claims(split: Split, answer: Answer, width: number): { fold: Fold; claim: Claim }[] {
	const parts = (group: readonly Cell[], rows: Rows) =>
		rows.filter((row) => canonical(row.slice(1, 1 + width)) === canonical(group));
	const pairs = [
		...(answer.whole?.rows ?? []).map((w) => [w, parts(w.slice(0, width), answer.rows)] as const),
		...(answer.whole?.totals ?? []).map((w) => [w, answer.totals ?? []] as const),
	];
	return pairs.flatMap(([whole, buckets]) => {
		const shift = whole.length - split.whole.measures.length;
		return merging(split).map(({ at, fold }) => ({
			fold,
			claim: {
				column: `m${at + 1}`,
				whole: whole[shift + at] ?? null,
				parts: buckets.map((b) => b[1 + shift + at] ?? null),
			},
		}));
	});
}

describe("a measure that adds up (rule 2)", () => {
	it("has each group's buckets, partial first and last ones included, fold into its whole row", () => {
		const world = MEASURES.filter((m) => accepted(m));
		fc.assert(
			fc.property(
				splits(world),
				fc.constantFrom<Grain>("hour", "day", "week", "month"),
				fc.boolean(),
				(split, grain, total) => {
					const q = byGrain(split, grain, total);
					const input = {
						model: split.model,
						data: split.data,
						query: q,
						principal: { channel: "user" as const, viewer: { id: "u1", tenant: { org: "o1" } } },
						now: NOW,
						calendar: UTC,
					};
					const answer = evaluate(input);
					const width = (q.dimensions ?? []).length;
					const broken = claims(split, answer, width).filter((c) => !holds(c.fold, c.claim));
					expect(broken).toEqual([]);
				},
			),
			{ numRuns: 500 },
		);
	}, 60_000);
});

describe("time.whole without a grain (rule 6)", () => {
	it("is refused by the query schema and by the oracle, and accepted with one", () => {
		fc.assert(
			fc.property(query, (q) => {
				if (q.time === undefined) return;
				const { grain, ...time } = q.time;
				const none = { ...q, time: { ...time, whole: true as const } };
				expect(parseWireQuery(none)).toMatchObject({
					ok: false,
					issues: expect.arrayContaining([expect.objectContaining({ path: ["time", "whole"] })]),
				});
				const refused = oracle(derive(none, OWNER, [], UTC));
				expect(refused).toEqual({ error: "QUERY_INVALID" });
				if (grain === undefined || !parseWireQuery(q).ok) return;
				expect(parseWireQuery({ ...q, time: { ...q.time, whole: true } }).ok).toBe(true);
			}),
			{ numRuns: 200 },
		);
	});
});
