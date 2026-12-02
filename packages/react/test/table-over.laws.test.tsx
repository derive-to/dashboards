import type { ResultCell, ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { beforeOf, coursesOf, tableAnswer } from "../src/renderers/table-over";
import { dotReach, dotScale, reachOf, shareOf, wholeAndPart } from "../src/renderers/table-scale";

// A table over time and the whole: its rows are the whole's, a row's small chart is its own
// buckets and no other row's, and its row in the period before is found by its groups. And what
// a dot and a part are measured against.

const COLUMNS: ResultColumn[] = [
	{ id: "t", role: "time", label: "Week", type: "time", grain: "week" },
	{ id: "d1", role: "dimension", label: "Offer", type: "string" },
	{ id: "m1", role: "measure", label: "Shown", type: "int", additive: true },
];
const WEEKS = ["2026-08-17", "2026-08-24", "2026-08-31", "2026-09-07"];
const buckets = WEEKS.map((label) => ({
	label,
	from: `${label}T00:00:00Z`,
	to: `${label}T00:00:00Z`,
}));

type Counts = Record<string, (number | undefined)[]>;

/**
 * A small world of answers: for some offers, a count in some of the weeks. An offer with every
 * week, one with weeks missing at either end and in the middle, one with a single week, one
 * with none, and one of nothing but zeros.
 */
const WORLD: readonly Counts[] = [
	{ Discount: [200, 180, 210, 190] },
	{
		Discount: [200, 180, 210, 190],
		Pause: [undefined, 90, undefined, 110],
		Redirect: [3, 0, 4, 1],
	},
	{ Contact: [undefined, undefined, undefined, 40], Pause: [0, 0, 0, 0] },
	{
		Discount: [5, undefined, undefined, undefined],
		Redirect: [undefined, undefined, undefined, undefined],
	},
];

/** Every pair of the world's answers: one as the period, one as the period before. */
const PAIRS = WORLD.flatMap((given) => WORLD.map((was) => [given, was] as const));

const sum = (values: readonly (number | undefined)[]) =>
	values.reduce<number>((all, value) => all + (value ?? 0), 0);

/** An offer's weeks as its small chart reads them: no value in a week it has no row in, and no chart at all with no row. */
const courseOf = (weeks: readonly (number | undefined)[]) =>
	weeks.some((n) => n !== undefined) ? weeks.map((n) => n ?? null) : undefined;

/** What an offer came to in the period before; none for one that period does not have. */
const wasOf = (was: Counts, offer: string) => {
	const weeks = was[offer];
	return weeks === undefined ? undefined : sum(weeks);
};

/** The answer a server gives for those counts: a row a week an offer has one, and each offer over them all. */
function answerOf(given: Counts, before?: Counts): TileAnswer {
	const rows = Object.entries(given).flatMap(([offer, weeks]) =>
		weeks.flatMap((n, week): ResultCell[][] =>
			n === undefined ? [] : [[WEEKS[week] ?? "", offer, n]],
		),
	);
	const wholeOf = (of: Counts): ResultCell[][] => [
		...Object.entries(of).map(([offer, weeks]): ResultCell[] => [offer, sum(weeks)]),
		[{ mark: "all" }, sum(Object.values(of).flat())],
	];
	const compare =
		before === undefined ? {} : { compare: { rows: [], whole: { rows: wholeOf(before) } } };
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a test's answer holds what a table reads, not a whole receipt
	return {
		columns: COLUMNS,
		rows,
		time: { grain: "week", buckets },
		whole: { rows: wholeOf(given) },
		...compare,
	} as unknown as TileAnswer;
}

describe("law: a table over the whole draws the whole", () => {
	it("its rows are the whole's own rows, in the answer's columns without the time column", () => {
		for (const given of WORLD) {
			const answer = answerOf(given);
			const drawn = tableAnswer(answer);
			expect(drawn.columns.map((column) => column.id)).toEqual(["d1", "m1"]);
			// The same arrays, not copies: a click on a row finds what it opens by the row itself.
			expect(drawn.rows.every((row, i) => row === answer.whole?.rows[i])).toBe(true);
			expect(drawn.rows).toHaveLength(Object.keys(given).length + 1);
		}
	});

	it("is the answer itself when it has no whole", () => {
		const { whole: _whole, ...plain } = answerOf({ Discount: [1, 2, 3, 4] });
		expect(tableAnswer(plain)).toBe(plain);
	});
});

describe("law: a row's small chart is its own buckets", () => {
	it("each row of the whole reads its group's value in every bucket, in time order, and none where it has no row", () => {
		for (const given of WORLD) {
			const answer = answerOf(given);
			const course = coursesOf(answer, "m1");
			const groups = tableAnswer(answer).rows.slice(0, -1);
			expect(groups.map((row) => course?.(row))).toEqual(
				Object.values(given).map((weeks) => courseOf(weeks)),
			);
		}
	});

	it("is none for an answer with no buckets, no whole, or no such column", () => {
		const answer = answerOf({ Discount: [1, 2, 3, 4] });
		const { whole: _whole, ...plain } = answer;
		const { time: _time, ...untimed } = answer;
		expect([coursesOf(plain, "m1"), coursesOf(untimed, "m1"), coursesOf(answer, "m9")]).toEqual([
			undefined,
			undefined,
			undefined,
		]);
	});
});

describe("law: a row's row in the period before is found by its groups", () => {
	it("over the whole, it is the comparison's whole row of the same offer, and the total's is the total", () => {
		for (const [given, was] of PAIRS) {
			const answer = answerOf(given, was);
			const before = beforeOf(answer);
			const found = tableAnswer(answer).rows.map((row) => before?.(row)?.[1]);
			const offers = Object.keys(given).map((offer) => wasOf(was, offer));
			expect(found).toEqual([...offers, sum(Object.values(was).flat())]);
		}
	});

	it("is none with no comparison, and none for rows that are buckets themselves", () => {
		const answer = answerOf({ Discount: [1, 2, 3, 4] }, { Discount: [1, 1, 1, 1] });
		const { compare: _compare, ...alone } = answer;
		const { whole: _whole, ...bucketed } = answer;
		expect([beforeOf(alone), beforeOf(bucketed)]).toEqual([undefined, undefined]);
	});
});

const column = (values: readonly number[], total?: number): ResultCell[][] => [
	...values.map((n, i): ResultCell[] => [`row ${String(i)}`, n]),
	...(total === undefined ? [] : [[{ mark: "all" } as const, total]]),
];

/** Columns of values with their totals: rates as fractions and as points, counts, one value, and a total past every row. */
const COLUMNS_OF: readonly (readonly [readonly number[], number])[] = [
	[[0.288, 0.213, 0.065, 0.393, 0.165, 0.07], 0.242],
	[[28.8, 21.3, 6.5, 39.3], 24.2],
	[[2411, 1356, 495, 252, 194, 43], 4751],
	[[1], 1],
	[[0.5, 0.25], 0.5],
	[[0.001, 0.0004], 0.0007],
	[[3, 7, 9.99], 12],
];

const ROUND = [1, 2, 2.5, 5, 10];

describe("law: the scale a column's dots stand on", () => {
	it("is a round number no value is past, the total's among them, and the least such", () => {
		for (const [values, total] of COLUMNS_OF) {
			const rows = column(values, total);
			const bounds = dotScale(rows, 1);
			const scale = bounds.most;
			const most = Math.max(total, ...values);
			const unit = 10 ** Math.floor(Math.log10(scale));
			expect(scale).toBeGreaterThanOrEqual(most);
			expect(ROUND.some((step) => Math.abs(scale / unit - step) < 1e-9)).toBe(true);
			// No smaller round number holds the largest: the scale is never more than 2.5 times it.
			expect(scale).toBeLessThanOrEqual(most * 2.5 * (1 + 1e-9));
			expect(dotReach(total, bounds)).toBe(reachOf(total, scale));
		}
	});

	it("reads rates of 41% at most on a scale to 50%, has no tick with no total, and is nothing for a column of nothing", () => {
		const rows = column([0.29, 0.07, 0.41]);
		expect(dotScale(rows, 1).most).toBe(0.5);
		expect(dotReach(null, dotScale(rows, 1))).toBeUndefined();
		expect(dotScale(column([0, 0], 0), 1).most).toBe(0);
	});
});

/** Rows of a whole and a share of it that is its part. */
const SHARES: readonly (readonly (readonly [number, number])[])[] = [
	[
		[2411, 0.288],
		[1356, 0.213],
		[43, 0.07],
	],
	[
		[10, 1],
		[20, 0.5],
	],
	[
		[0, 0],
		[5, 0],
	],
	[
		[7, 1],
		[9, 1],
	],
];

/**
 * What the two columns are when named the other way round: where some row has less of the
 * part, it is the part whichever is named first; where every row has as much of each, either is.
 */
const turned = (pairs: readonly (readonly [number, number])[]) =>
	pairs.some(([whole, share]) => whole * share < whole)
		? { whole: 1, part: 2 }
		: { whole: 2, part: 1 };

/** Whether a share is of its whole: no less than nothing and no more than all of it. */
const within = (share: number) => share >= 0 && share <= 1;

/** Each row's share of its whole, where it has one. */
const sharesOf = (rows: readonly ResultCell[][]) =>
	rows.flatMap((row) => shareOf(row[1] ?? null, row[2] ?? null) ?? []);

describe("law: a whole and its part", () => {
	it("the part is the column no row has more of, whichever is named first, and its share is within the whole", () => {
		for (const pairs of SHARES) {
			const rows = pairs.map(([whole, share], i): ResultCell[] => [
				`row ${String(i)}`,
				whole,
				whole * share,
			]);
			expect(wholeAndPart(rows, 1, 2)).toEqual({ whole: 1, part: 2 });
			expect(wholeAndPart(rows, 2, 1)).toEqual(turned(pairs));
			expect(sharesOf(rows).filter((share) => !within(share))).toEqual([]);
		}
	});

	it("is none when each has more on some row, when either falls below nothing, and when no row has both", () => {
		expect(
			wholeAndPart(
				[
					["a", 5, 3],
					["b", 2, 4],
				],
				1,
				2,
			),
		).toBeUndefined();
		expect(wholeAndPart([["a", 5, -3]], 1, 2)).toBeUndefined();
		expect(wholeAndPart([["a", 5, null]], 1, 2)).toBeUndefined();
		expect(shareOf(0, 0)).toBeUndefined();
	});
});
