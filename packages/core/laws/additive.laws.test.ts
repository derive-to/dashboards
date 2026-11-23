import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	addsUp,
	type Cell,
	type ResultColumn,
	resultColumns,
	roleOf,
	type WireQuery,
} from "../src/index";
import { evaluate } from "../src/oracle/index";
import { type Claim, type Fold, holds } from "./additive-claims";
import {
	accepted,
	aliasOf,
	type Drawn,
	MEASURES,
	modelOf,
	type Split,
	splits,
} from "./additive-world";

/**
 * A renderer stacks or sums the parts of a split only where the answer's column says
 * `additive: true` (read through `addsUp`). These tie that word, and the model's merge rule it
 * comes from, to the oracle: the value over a group equals the sum (or the least, or the
 * greatest) of the values over the group's parts when the query is split by one more field.
 *
 * How values are compared. An exact cell written to fewer than six places is compared
 * exactly. A quotient is rounded once per cell, to six places: off by half a millionth at
 * most. Each of the two calcs that may read it can multiply that by the count of every row,
 * twelve at most in this world, so a cell written to six places or more is compared to within
 * a ten-thousandth for each cell in the equation, the whole's and each part's. A float sum
 * depends on the order it is added in, so floats are compared to within a billionth of the
 * largest value in the equation.
 *
 * A part with no value is not a zero: it adds nothing, for a calc as for a measure. A calc is
 * null where any cell it reads is, which is why a calc that reads two entries never says it
 * adds up: a part with one of them and not the other would be left out of the sum whole.
 *
 * A split here is by a field of the rows, never by time. A share of its time bucket adds up
 * across the groups of one bucket, which is what a chart stacks; the buckets of a split by
 * time each have their own whole.
 */

const NOW = new Date(Date.UTC(2026, 10, 11));
const BASE = {
	principal: { channel: "user" as const, viewer: { id: "u1", tenant: { org: "o1" } } },
	now: NOW,
	calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const,
};

/** The measures of the world the model check accepts. */
const ACCEPTED = MEASURES.filter((m) => accepted(m));

/** A split's two answers: each group's row of the whole query, with the rows of its parts. */
type Answered = { columns: ResultColumn[]; groups: { whole: Cell[]; parts: Cell[][] }[] };

function answered(split: Split): Answered {
	const input = { ...BASE, model: split.model, data: split.data };
	const columns = resultColumns(split.model, split.whole);
	const width = columns.findIndex((c) => roleOf(c) === "measure");
	const keyOf = (row: readonly Cell[]) => JSON.stringify(row.slice(0, width));
	const parts = Map.groupBy(evaluate({ ...input, query: split.parts }).rows, keyOf);
	const whole = evaluate({ ...input, query: split.whole }).rows;
	return {
		columns,
		groups: whole.map((row) => ({ whole: row, parts: parts.get(keyOf(row)) ?? [] })),
	};
}

/** Every group's cell in the column at `i`, with its parts' cells: one field further along. */
function claimsOf(answer: Answered, i: number): Claim[] {
	return answer.groups.map((group) => ({
		column: answer.columns[i]?.id ?? "",
		whole: group.whole[i] ?? null,
		parts: group.parts.map((part) => part[i + 1] ?? null),
	}));
}

/** The claims of every column that says it adds up, which the oracle does not bear out. */
function brokenSums(split: Split): Claim[] {
	const answer = answered(split);
	return answer.columns.flatMap((column, i) =>
		addsUp(column) ? claimsOf(answer, i).filter((c) => !holds("sum", c)) : [],
	);
}

const foldOf = (measure: Drawn): Fold | undefined =>
	measure.def.merge === "none" ? undefined : measure.def.merge;

/** The claims of every measure the model merges, which the oracle does not bear out. */
function brokenMerges(split: Split): Claim[] {
	const answer = answered(split);
	return split.measures.flatMap((measure, at) => {
		const fold = foldOf(measure);
		const i = answer.columns.findIndex((c) => c.id === aliasOf(at));
		return fold === undefined ? [] : claimsOf(answer, i).filter((c) => !holds(fold, c));
	});
}

/** The merge each kind's parts combine by. A kind not named here has none. */
const TAKES: Readonly<Record<string, Fold>> = { count: "sum", sum: "sum", min: "min", max: "max" };
const takes = (measure: Drawn) =>
	measure.def.merge === "none" || TAKES[measure.kind] === measure.def.merge;

const NOTHING_ELSE = { org_id: "o1", region: null, buyer: null, score: null };
const sale = (id: string, team: string, cents: number, at: string) => ({
	...NOTHING_ELSE,
	id,
	team,
	cents,
	at,
});
const COMPARED = {
	kind: "aggregate" as const,
	source: "sale",
	measures: [{ id: "m1" as const, measure: "sale.amount" }],
	calc: [{ id: "c1" as const, formula: { ref: "m1" as const, of: "previous" as const } }],
	time: {
		dimension: "sale.at",
		range: { from: "2026-11-03T00:00:00Z", to: "2026-11-05T00:00:00Z" },
		compare: "previous_period" as const,
	},
};
/** Team a sold 1.00 now and 3.00 before; team b sold 5.00 before and nothing since. */
const GONE: Split = {
	model: modelOf([]),
	measures: [],
	whole: COMPARED,
	parts: { ...COMPARED, dimensions: [{ id: "d1", member: "sale.team" }] },
	data: {
		sale: [
			sale("s1", "a", 100, "2026-11-03T05:00:00Z"),
			sale("s2", "a", 300, "2026-11-01T05:00:00Z"),
			sale("s3", "b", 500, "2026-11-02T05:00:00Z"),
		],
	},
};

const ROWS = { ref: "m1" as const };
const ALL_ROWS = { ref: "m1" as const, of: "total" as const };
const SCALED: WireQuery = {
	kind: "aggregate",
	source: "sale",
	measures: [{ id: "m1", measure: "sale.rows" }],
	calc: [
		{ id: "c1", formula: { op: "/", args: [ROWS, ALL_ROWS] } },
		{ id: "c2", formula: { op: "*", args: [{ ref: "c1" }, ALL_ROWS] } },
		{ id: "c3", formula: { op: "*", args: [{ ref: "c2" }, ALL_ROWS] } },
	],
};
const DAY = "2026-11-01T05:00:00Z";
/** Seven sales, by teams of one, two, one and three: no team's share of seven is exact at six places. */
const SEVENTHS: Split = {
	model: modelOf([]),
	measures: [],
	whole: SCALED,
	parts: { ...SCALED, dimensions: [{ id: "d1", member: "sale.team" }] },
	data: {
		sale: ["a", "b", "b", "c", "d", "d", "d"].map((team, i) => sale(`s${i}`, team, 100, DAY)),
	},
};

describe("a column that says it adds up", () => {
	it("has, for every measure and calc, the oracle's value over a group equal to the sum over the group's parts", () => {
		fc.assert(
			fc.property(splits(ACCEPTED), (split) => {
				expect(brokenSums(split)).toEqual([]);
			}),
			{ numRuns: 1000 },
		);
	}, 60_000);

	it("is borne out for a share scaled back up by the count of rows twice, which carries each share's rounding forty-nine times over", () => {
		const decimal = (v: string) => ({ t: "decimal", v });
		expect(claimsOf(answered(SEVENTHS), 3)).toEqual([
			{
				column: "c3",
				whole: decimal("49.000000"),
				parts: ["6.999993", "13.999986", "6.999993", "20.999979"].map((v) => decimal(v)),
			},
		]);
		expect(brokenSums(SEVENTHS)).toEqual([]);
	});
});

describe("a previous value", () => {
	it("is not said to add up: a group gone since the comparison period is in the whole's and in no part's", () => {
		const says = resultColumns(GONE.model, GONE.whole).map((column) => [column.id, addsUp(column)]);
		expect(says).toEqual([
			["m1", true],
			["c1", false],
		]);
		expect(claimsOf(answered(GONE), 1)).toEqual([
			{ column: "c1", whole: { t: "decimal", v: "8.00" }, parts: [{ t: "decimal", v: "3.00" }] },
		]);
	});
});

describe("a measure's merge", () => {
	it("is accepted by the model check exactly when it is none or the one its kind combines by", () => {
		expect(MEASURES.map((m) => [m.name, m.kind, accepted(m)])).toEqual(
			MEASURES.map((m) => [m.name, m.kind, takes(m)]),
		);
	});

	it("is how the oracle's values over the parts of a group combine into the group's", () => {
		fc.assert(
			fc.property(splits(ACCEPTED), (split) => {
				expect(brokenMerges(split)).toEqual([]);
			}),
			{ numRuns: 1000 },
		);
	}, 60_000);
});
