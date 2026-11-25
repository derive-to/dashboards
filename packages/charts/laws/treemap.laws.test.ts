import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { keyOf, measure as measureOf, renderSvg, treemapChart } from "../src/index";
import {
	envs,
	headers,
	LONG_HEADER,
	measures,
	names,
	placeSlots,
	roomyEnvs,
	rowsOf,
	settled,
	sometimes,
	twinless,
	values,
} from "./arbitraries";
import { sized } from "./every-kind-cases";
import { leftKeys, stopsOf, texts } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";
import { linesUnderCut, paintsOff, palette } from "./scene-reads";
import {
	areasOff,
	belowZero,
	cellsOf,
	cornerOff,
	crowded,
	footLines,
	footOwed,
	type Given,
	heldOf,
	leftWithRoom,
	namesOff,
	otherAlone,
	otherApart,
	otherNotLast,
	othersIn,
	ownCells,
	shadesOff,
	smallOf,
	smallOff,
	strayCells,
	unaccounted,
	unread,
	wordsAstray,
} from "./treemap-cells";
import { OTHER_KEY, otherGiven } from "./whole-reads";

/**
 * A treemap keeps every law of a chart, for any rows: none, one, more than any plot has room
 * for, values missing, not finite, zero or below zero, two with one label, a host's own Others,
 * any palette place, in any measure (one that does not add up among them). Its own laws: every
 * cell's area is its value's share of the plot among the cells drawn, Other's the sum of the
 * rows it holds; cells never overlap, are parted by the gap, lie inside the plot and are large
 * enough to find; the cells of rows and the rows named as left out are exactly the rows given;
 * no word lies outside its cell or touches its edge; a larger value is never paler; the largest
 * is at the top left; every cell wears the chart's colour and Other the grey; Other is one cell,
 * laid last, holding two rows or more or a host's own Other; parts too small to find even
 * together are left out and named, and take no row's cell with them; what has no area is said;
 * the reader's table carries every row; and a measure that does not add up draws no cell.
 */
const oneRow: fc.Arbitrary<Given> = fc
	.record({
		label: fc.oneof(
			{ weight: 15, arbitrary: names },
			{ weight: 1, arbitrary: fc.constant("Other") },
		),
		value: values,
		other: sometimes(fc.constant(true), 8),
	})
	.map(({ label, value, other }) => ({ label, value, ...(other === undefined ? {} : { other }) }));

const treemaps = fc.record({
	rows: twinless(rowsOf(oneRow)),
	env: envs,
	header: headers,
	measure: measures,
	slot: placeSlots,
});

type Case = typeof treemaps extends fc.Arbitrary<infer T> ? T : never;

const chart = ({ rows, env, header, measure, slot }: Case) =>
	treemapChart(rows, { ...header, measure, slot }, env);

/** Rows each keyed apart from the rest, so a cell is matched to one row by its key. */
const apart = treemaps.map((given) => ({
	...given,
	rows: given.rows.map((row, i) => ({ ...row, key: `#${String(i)}` })),
}));

/** A few rows each with a value of the same order, in a measure that adds up, in a chart with room for them all. */
const roomy = fc.record({
	rows: fc
		.array(fc.integer({ min: 10, max: 100 }), { minLength: 1, maxLength: 5 })
		.map((sizes) => sizes.map((value, i) => ({ label: `R${String(i)}`, value }))),
	env: roomyEnvs,
	header: headers,
	measure: measures.filter((one) => one.additive !== false),
	slot: placeSlots,
});

/** What the fixed cases share, unless they say otherwise: no header, the first palette place. */
const BASE = { header: {}, slot: 0 };

/**
 * A case a law once failed on: every part folded into Other, and a row named as the pointer's
 * own "value" line is keyed, so the grey of Other's line read as that row's colour.
 */
const NAMED_AS_AN_ITEM: Case = {
	...BASE,
	rows: [
		{ label: "value", value: 0 },
		{ label: "Small", value: 100 },
		{ label: "Large", value: 9_931_018.5 },
	],
	env: sized(120, 80),
	measure: measureOf("Value", { currency: "USD" }),
};

/**
 * A case a law once failed on: sixty parts in a card, the smallest 21 together 4.5% of the
 * whole. They were left out and the parts kept filled the plot, each drawn larger than its
 * share; together they are large enough for an Other cell, so they fold into it.
 */
const SIXTY: Case = {
	...BASE,
	rows: Array.from({ length: 60 }, (_v, i) => ({
		label: `Account ${String(i + 1)}`,
		key: `#${String(i)}`,
		value: Math.round(200_000 / (i + 1) ** 1.3),
	})),
	env: sized(640, 320),
	measure: measureOf("MRR", { currency: "USD" }),
};

/**
 * A case a law once failed on: a large part and one too small to draw, in a plot wider than
 * tall. What is left out leaves a strip of surface down the right edge nine thousandths of a
 * pixel wide, which the law took for no room at all.
 */
const SLIVER: Case = {
	...BASE,
	rows: [
		{ label: "Accounts", value: 3_333_000 },
		{ label: "Tiny", value: 100 },
	],
	env: sized(300, 170),
	measure: measureOf("Value", { currency: "USD" }),
};

/**
 * One to three parts far too small to draw beside rows of tens: a billionth of one, so together
 * they are under a pixel square of any plot, and move no cell by more than rounding does.
 */
const slivers = fc
	.array(fc.constant(1e-9), { minLength: 1, maxLength: 3 })
	.map((sizes) => sizes.map((value, i) => ({ label: `Tiny${String(i)}`, value })));

/**
 * Rows keyed apart, their values few so that many tie, some missing, below zero or zero, and the
 * same rows in another order: a treemap lays them by value and ties by key, and names those it
 * does not draw so too, never by the order they came in.
 */
const shuffled = fc
	.record({
		values: fc.array(fc.constantFrom<number | null>(null, -2, -1, 0, 1, 2, 3, 5, 40), {
			minLength: 1,
			maxLength: 24,
		}),
		env: envs,
		measure: measures.filter((one) => one.additive !== false),
		slot: placeSlots,
	})
	.chain((given) => {
		const rows = given.values.map((value, i) => ({ label: `Part ${String(i)}`, value }));
		return fc
			.shuffledSubarray(rows, { minLength: rows.length, maxLength: rows.length })
			.map((again) => ({ ...given, header: {}, rows, again }));
	});

/** The three rows the order law once failed on: two tied, given in either order. */
const TIED: typeof shuffled extends fc.Arbitrary<infer T> ? T : never = {
	...BASE,
	values: [3, 3, 1],
	env: sized(400, 240),
	measure: measureOf("Tickets"),
	rows: [
		{ label: "Billing", value: 3 },
		{ label: "Setup", value: 3 },
		{ label: "Docs", value: 1 },
	],
	again: [
		{ label: "Setup", value: 3 },
		{ label: "Billing", value: 3 },
		{ label: "Docs", value: 1 },
	],
};

/** Rows of every kind a treemap does not draw, beside a few it does: the line under it names four reasons. */
const HOSTILE: Case = {
	...BASE,
	rows: [
		{ label: "Enterprise", value: 182_400 },
		{ label: "Business", value: null },
		{ label: "Refunds", value: -5000 },
		{ label: "Zero plan", value: 0 },
		{ label: "Tiny", value: 0.004 },
		{ label: "عميل كبير جداً في المنطقة", value: 50_000 },
		{ label: "大客户", value: 30_000 },
	],
	env: sized(400, 240),
	measure: measureOf("MRR", { currency: "USD" }),
};

/**
 * A case a law once failed on: to name a part of a billionth, the line under the plot took a
 * second line, and the plot it left had no room to find a part of 5%, left out with it.
 */
const SECOND_LINE: [
	typeof roomy extends fc.Arbitrary<infer T> ? T : never,
	typeof slivers extends fc.Arbitrary<infer T> ? T : never,
] = [
	{
		...BASE,
		rows: [40, 46, 46, 46, 10].map((value, i) => ({ label: `R${String(i)}`, value })),
		env: sized(253, 240),
		header: LONG_HEADER,
		measure: measureOf("Value", { currency: "USD" }),
	},
	[{ label: "Tiny0", value: 1e-9 }],
];

/** A row with no value: it has no cell, and the line under the plot names it. */
const NO_VALUE = { label: "None", value: null };

/** The rows as the laws read them: a value that is not finite is missing. */
const read = (rows: Case["rows"]): Given[] =>
	rows.map((row) => ({ ...row, value: settled(row.value) }));

describe("a treemap", () => {
	sceneLaws(
		treemaps.map(
			(given): Drawn => ({
				env: given.env,
				// With no part above zero it names its rows, as a parts chart does.
				some: given.measure.additive !== false && given.rows.length > 0,
				draw: () => chart(given),
				settled: () => chart({ ...given, rows: read(given.rows) }),
			}),
		),
	);

	it("draws every cell's area as its value's share of the whole, Other's the sum of what it holds, what is left out leaving its room", () => {
		fc.assert(
			fc.property(apart, (given) => {
				expect(areasOff(chart(given), read(given.rows))).toEqual([]);
			}),
			{ examples: [[SIXTY]] },
		);
	});

	it("parts every two cells by the gap, inside the plot, each large enough to find", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				const scene = chart(given);
				expect(crowded(scene)).toEqual([]);
				expect(strayCells(scene)).toEqual([]);
			}),
		);
	});

	it("draws or names as left out every row given, each once", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				expect(unaccounted(chart(given), read(given.rows))).toBe(false);
			}),
		);
	});

	it("draws one grey Other cell at most, laid last, holding two rows or more or a host's own Other, and says what it holds", () => {
		fc.assert(
			fc.property(apart, (given) => {
				const scene = chart(given);
				const rows = read(given.rows);
				const held = heldOf(scene, rows).length;
				expect(othersIn(scene)).toBe(Math.min(1, held));
				expect(otherAlone(scene, rows)).toBe(false);
				expect(otherNotLast(scene)).toBe(false);
				expect(scene.summary.includes(`: ${String(held)} parts, `)).toBe(held > 1);
			}),
		);
	});

	it("draws a row that is Other as the host says, by its flag or its name, only in the grey Other cell", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				expect(otherApart(chart(given), read(given.rows))).toEqual([]);
			}),
		);
	});

	it("carries in its reader's table every row given, once: as a cell, held by Other, or with why it has no cell", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				expect(unread(chart(given), read(given.rows))).toEqual([]);
			}),
		);
	});

	it("draws no cell and writes no share of a measure that does not add up, and says why on screen", () => {
		fc.assert(
			fc.property(
				treemaps.filter((given) => given.rows.length > 0),
				roomyEnvs,
				(given, env) => {
					const rate = measureOf("Churn", { percent: true });
					const scene = chart({ ...given, env, measure: rate });
					expect(cellsOf(scene)).toEqual([]);
					expect(stopsOf(scene)).toEqual([]);
					expect(texts(scene, "more")).toEqual(["These values do not add up to a whole"]);
					expect(scene.summary).toMatch(
						/Its values do not add up to a whole, so no part is drawn\.$/u,
					);
				},
			),
		);
	});

	it("leaves out as too small only the smallest rows, with no Other drawn, and says so", () => {
		fc.assert(
			fc.property(apart, (given) => {
				const scene = chart(given);
				const rows = read(given.rows);
				expect(smallOff(scene, rows)).toBe(false);
				expect(scene.summary.includes("Too small to draw: ")).toBe(smallOf(scene, rows) > 0);
			}),
		);
	});

	it("leaves parts out only where an Other cell of them would be too small to find, their room left as surface", () => {
		fc.assert(
			fc.property(apart, (given) => {
				expect(leftWithRoom(chart(given), read(given.rows))).toEqual([]);
			}),
			{ examples: [[SIXTY], [SLIVER]] },
		);
	});

	it("takes no row's cell, and draws no Other, for parts too small to draw even together, and names them", () => {
		fc.assert(
			fc.property(roomy, slivers, (given, tiny) => {
				// Both charts have a line under the plot, so the parts added take no room from the cells.
				const rows = [...given.rows, NO_VALUE];
				const before = chart({ ...given, rows });
				const scene = chart({ ...given, rows: [...rows, ...tiny] });
				expect(ownCells(scene)).toEqual(ownCells(before));
				expect(othersIn(scene)).toBe(othersIn(before));
				expect(leftKeys(scene).filter((key) => key.startsWith("Tiny"))).toEqual(
					leftKeys(scene).length > 0 ? tiny.map((row) => row.label) : [],
				);
			}),
			{ examples: [SECOND_LINE] },
		);
	});

	it("draws the same picture and says the same whatever order its rows come in, ties too", () => {
		fc.assert(
			fc.property(shuffled, (given) => {
				const first = chart(given);
				const again = chart({ ...given, rows: given.again });
				expect(renderSvg(again)).toBe(renderSvg(first));
				expect(again.summary).toBe(first.summary);
				expect(stopsOf(again)).toEqual(stopsOf(first));
			}),
			{ examples: [[TIED]] },
		);
	});

	it("writes the line naming what it does not draw whole, a count of the rest only after a name", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				expect(linesUnderCut(chart(given))).toEqual([]);
			}),
			{
				examples: [[HOSTILE], [{ ...HOSTILE, env: sized(375, 280) }]],
			},
		);
	});

	it("keeps every word clear inside its own cell", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				expect(wordsAstray(chart(given), given.env.measure)).toEqual([]);
			}),
		);
	});

	it("never draws a larger value paler than a smaller one", () => {
		fc.assert(
			fc.property(apart, (given) => {
				expect(shadesOff(chart(given), read(given.rows))).toEqual([]);
			}),
		);
	});

	it("lays the largest row with a cell of its own at the plot's top left", () => {
		fc.assert(
			fc.property(apart, (given) => {
				expect(cornerOff(chart(given), read(given.rows))).toBe(false);
			}),
		);
	});

	it("draws every row's cell in the chart's own colour at its slot and Other in grey, and what a pointer finds in each", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				// A host's own Other is drawn as the grey Other cell, under its own key.
				const rows = given.rows.map((one) => ({ keys: [keyOf(one)], other: otherGiven(one) }));
				// Other is a thing too, in its grey: a chart may be Other alone, and its stop is no row's.
				const things = [...rows, { keys: [OTHER_KEY], other: true }];
				expect(paintsOff(chart(given), things, palette(given.slot))).toEqual([]);
			}),
			{ examples: [[NAMED_AS_AN_ITEM]] },
		);
	});

	it("gives a pointer one stop for each cell, under the cell's key", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				const scene = chart(given);
				const stops = stopsOf(scene).map((stop) => stop.key);
				expect(stops).toEqual(cellsOf(scene).map((cell) => cell.key));
			}),
		);
	});

	it("names in its summary every row with no value and every row below zero, by why, and names them under the plot", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				const scene = chart(given);
				const rows = read(given.rows);
				// A measure that does not add up has no parts to speak of: its summary says so alone.
				const adds = given.measure.additive !== false;
				const none = adds && rows.some((row) => row.value === null);
				const below = adds && rows.some((row) => belowZero(row));
				expect(/(?:^|\. )No value(?:, not in the shares)?: /u.test(scene.summary)).toBe(none);
				expect(/(?:^|\. )Below zero(?:, not in the shares)?: /u.test(scene.summary)).toBe(below);
				// The line may take a second line where one name a reason fits only on two.
				expect(Math.min(1, footLines(scene))).toBe(footOwed(scene, rows));
				expect(footLines(scene)).toBeLessThanOrEqual(2);
			}),
		);
	});

	it("draws every row as a cell of its own when a few of one order have the room", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				const scene = chart(given);
				expect(
					cellsOf(scene)
						.map((cell) => cell.key)
						.toSorted(),
				).toEqual(given.rows.map((row) => row.label).toSorted());
				expect(scene.left).toBeUndefined();
			}),
		);
	});

	it("writes every name as its row's words, or cut with its whole kept", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				expect(namesOff(chart(given), read(given.rows))).toEqual([]);
			}),
			// Found by a deep run: with no part above zero, a row named by spaces alone is named
			// whole in its row, as a parts chart names it, and no cell's lines are read.
			{ examples: [[{ ...NAMED_AS_AN_ITEM, rows: [{ label: "  ", value: 0 }] }]] },
		);
	});
});
