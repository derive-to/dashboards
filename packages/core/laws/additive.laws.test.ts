import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addsUp, type Cell, type ResultColumn, resultColumns, roleOf } from "../src/index";
import { evaluate } from "../src/oracle/index";
import { combine, type Num, numOf } from "../src/result/number";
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
 * exactly. A quotient is rounded once per cell, to six places, and each of the two calcs that
 * may read it can double that rounding, so a cell written to six places or more is compared
 * to within a hundred-thousandth for each part. A float sum depends on the order it is added
 * in, so floats are compared to within a billionth of the largest value in the equation.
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

type Fold = "sum" | "min" | "max";
const less = (a: Num, b: Num) => {
	const off = combine("-", a, b);
	return off.exact ? off.n < 0n : off.x < 0;
};
const FOLDS: Record<Fold, (a: Num, b: Num) => Num> = {
	sum: (a, b) => combine("+", a, b),
	min: (a, b) => (less(b, a) ? b : a),
	max: (a, b) => (less(a, b) ? b : a),
};

const size = (value: Num) => (value.exact ? 0 : Math.abs(value.x));
const magnitude = (n: bigint) => (n < 0n ? -n : n);

/** Whether the parts, folded, are the whole: as the note above compares them. */
function folds(fold: Fold, parts: readonly Num[], whole: Num): boolean {
	const [first, ...rest] = parts;
	if (first === undefined) return false;
	const folded = rest.reduce((a, b) => FOLDS[fold](a, b), first);
	const off = combine("-", folded, whole);
	if (!off.exact)
		return Math.abs(off.x) <= 1e-9 * Math.max(1, size(whole), ...parts.map((p) => size(p)));
	const rounded = whole.exact && whole.scale >= 6;
	return rounded ? magnitude(off.n) * 100_000n <= BigInt(parts.length) * off.d : off.n === 0n;
}

/** One group's cell in a column, and the cells of its parts. */
type Claim = { column: string; whole: Cell; parts: readonly Cell[] };

const isZero = (value: Num) => (value.exact ? value.n === 0n : value.x === 0);

/**
 * Whether a claim holds, for a measure and a calc alike. The parts with no value add nothing;
 * a column with no part that has a value has none itself, or is the zero a sum of nothing is.
 */
function holds(fold: Fold, claim: Claim): boolean {
	const parts = claim.parts.map((cell) => numOf(cell));
	const present = parts.flatMap((p) => (p === null ? [] : [p]));
	const whole = numOf(claim.whole);
	if (whole === null) return present.length === 0;
	return present.length === 0 ? fold === "sum" && isZero(whole) : folds(fold, present, whole);
}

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

describe("a column that says it adds up", () => {
	it("has, for every measure and calc, the oracle's value over a group equal to the sum over the group's parts", () => {
		fc.assert(
			fc.property(splits(ACCEPTED), (split) => {
				expect(brokenSums(split)).toEqual([]);
			}),
			{ numRuns: 1000 },
		);
	}, 60_000);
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
