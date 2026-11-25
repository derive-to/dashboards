import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { measure } from "../src/index";
import { LONG_HEADER } from "./arbitraries";
import { sized } from "./every-kind-cases";
import { type Drawn, sceneLaws } from "./scene-laws";
import { linesUnderCut, paintsOff, unnamedColours } from "./scene-reads";
import {
	apart,
	chartOf,
	type Given,
	pastCases,
	settledOf,
	someOf,
	stackCases,
} from "./stack-cases";
import {
	foldedWrong,
	groupedWrong,
	itemsWrong,
	largestShareWrong,
	missingOwed,
	pastUnnamed,
	rowsWrong,
	sharesWrong,
	stackedWrong,
	totalsWrong,
	zeroOwed,
} from "./stack-checks";
import { outOfOrder, paintedOf, unaccounted } from "./stack-reads";

/**
 * A stack keeps every law of a chart, for any rows and parts (`stack-cases.ts`). Its own laws:
 * stacked, each segment is as long as its value on the one scale every row shares, the partings
 * between segments aside, so a part reads the same in every row; as shares, every bar drawn is
 * the whole width and its segments, the partings taken out first, are in proportion to their
 * shares; side by side, each bar is its value's length from the zero line; a measure that does
 * not add up is never stacked, whatever is asked; a part wears one colour in every row, the one
 * the palette rule owes it; a row's marks keep the parts' order and never overlap; every row and
 * part given is drawn, folded into Other, or named as left out; only the smallest parts fold; a
 * row's total is written for every row drawn with one, or for none; a pointer finds every
 * segment; every missing value is counted.
 */

/** What the fixed cases share, unless they say otherwise: no header, stood and ordered by default. */
const BASE = { header: {}, arrange: undefined, sort: undefined };

/** Seven parts in a picture 160 by 100: a legend there names two, and the rows would draw all seven. */
const SEVEN_SMALL: Given = {
	...BASE,
	data: {
		rows: [{ label: "North" }, { label: "South" }],
		parts: ["New", "Expansion", "Reactivated", "Upgrade", "Partner", "Annual", "Other plan"].map(
			(label) => ({ label }),
		),
		values: [
			[40, 30, 20, 12, 9, 6, 4],
			[35, 28, 18, 10, 8, 5, 3],
		],
	},
	env: sized(160, 100),
	measure: measure("Revenue"),
};

/** Two rows whose last parts are 90 and 30: they were drawn 4.6 to 1, each after the first two px short. */
const PARTED: Given = {
	...BASE,
	data: {
		rows: [{ label: "Growth" }, { label: "Scale" }],
		parts: [{ label: "Kept" }, { label: "Paused" }, { label: "Left" }],
		values: [
			[1500, 400, 90],
			[1500, 400, 30],
		],
	},
	env: sized(400, 160),
	measure: measure("Sessions"),
};

/** A case a law once failed on: a part named ".", whose sentence ends in its own full stop. */
const ENDS_IN_A_STOP = {
	...BASE,
	data: { rows: [{ label: "" }], parts: [{ label: ".", key: "p0" }], values: [[]] },
	env: sized(120, 80),
	measure: measure("Value", { currency: "USD" }),
} satisfies Given;

/**
 * A case a law once failed on: bars side by side, every part folded into Other, whose value above
 * zero and value below zero add up to nothing, so no share is written and a missing value is
 * plain "No value".
 */
const SIDE_BY_SIDE = {
	...ENDS_IN_A_STOP,
	data: {
		rows: [{ label: "North" }],
		parts: [
			{ label: "New", key: "p0", other: true },
			{ label: "Lost", key: "p1", other: true },
			{ label: "Paused", key: "p2", other: true },
		],
		values: [[5, -5, null]],
	},
	arrange: "grouped",
} satisfies Given;

/** A case a law once failed on: the line naming zero values beside the line counting the rows left out. */
const ZERO_BESIDE_THE_REST = {
	...BASE,
	data: {
		rows: [
			{ label: "T", key: "r0" },
			{ label: "Lapsed", key: "r1" },
			{ label: "Paused", key: "r2" },
		],
		parts: [{ label: "Seats", key: "p0" }],
		values: [[0], [0], []],
	},
	env: sized(120, 181),
	header: LONG_HEADER,
	measure: measure("Value", { currency: "USD" }),
	arrange: "grouped",
} satisfies Given;

/** Rows by value, two of them tied and given out of their keys' order: ties go by key. */
const TIED_ROWS = {
	...BASE,
	data: {
		rows: [{ label: "Setup" }, { label: "Billing" }, { label: "Docs" }],
		parts: [{ label: "Open" }, { label: "Closed" }],
		values: [
			[2, 1],
			[1, 2],
			[1, 0],
		],
	},
	env: sized(400, 240),
	measure: measure("Tickets"),
	sort: "value",
} satisfies Given;

/** Two rows, a value of the second part below zero in the first: its shares are of those above zero. */
const BELOW_IN_A_SHARE: Given = {
	...BASE,
	data: {
		rows: [{ label: "A" }, { label: "B" }],
		parts: [{ label: "x" }, { label: "y" }],
		values: [
			[5, -3],
			[2, 4],
		],
	},
	env: sized(400, 200),
	measure: measure("Hours"),
};

// Cases laws failed on once a generated part was Other about one time in eight, not seven: each
// a stack of seven parts or more, none of them Other.

/** Seven parts with no name, none Other: past the palette's six. */
const SEVEN = Array.from({ length: 7 }, (_v, i) => ({ label: "", key: `p${String(i)}` }));

/** No rows of seven parts: nothing drawn, so no part drawn apart. */
const NO_ROWS = { ...BASE, data: { rows: [], parts: SEVEN, values: [] }, env: sized(120, 80) };
const NOTHING_DRAWN_APART: Given = { ...NO_ROWS, measure: measure("Value", { currency: "USD" }) };

/**
 * A row of a rate, its seventh part past the palette: named on the line of what has no mark, not
 * on the rows' own.
 */
const PAST_ALONE: Given = {
	...BASE,
	data: { rows: [{ label: "", key: "r0" }], parts: SEVEN, values: [[1, 1, 1, 1, 1, 1, 1]] },
	env: sized(120, 107),
	measure: measure("Value", { percent: true }),
};

/** Other of two parts with no value: it has no swatch, and goes by Other's key, not the last swatch's. */
const OTHER_OF_NOTHING: Given = {
	...BASE,
	data: {
		rows: [
			{ label: "", key: "r0" },
			{ label: "", key: "r1" },
		],
		parts: ["", " ", " ", "00 ", "", "", "", ""].map((label, i) => ({
			label,
			key: `p${String(i)}`,
		})),
		values: [[], [0, 0, 0, 1]],
	},
	env: sized(120, 127),
	measure: measure("Value", { currency: "USD" }),
	arrange: "stacked",
};

/** A rate with no rows under a long header, its picture the header alone: "Not shown: …" says nothing shown. */
const HEADER_ALONE: Given = {
	...NO_ROWS,
	header: LONG_HEADER,
	measure: measure("Value", { percent: true }),
};

/**
 * A row of a rate keyed as a part is ("p0", its name): the seventh part's value, not shown, was
 * judged by the colour of the part that shares the row's key.
 */
const ROW_KEYED_AS_A_PART: Given = {
	...PAST_ALONE,
	data: {
		rows: [{ label: "p0" }, { label: "" }],
		parts: SEVEN,
		values: [
			[1, 1, 1, 1, 1, 1, 1],
			[20_418, 1, 1, 1, 1, 1, 1],
		],
	},
	env: sized(120, 127),
};

/** A stack as the laws of every chart read it. */
const drawnOf = (given: Given): Drawn => ({
	env: given.env,
	some: someOf(given),
	draw: () => chartOf(given),
	settled: () => chartOf(settledOf(given)),
});

describe("a stack", () => {
	sceneLaws(
		stackCases.map((given) => drawnOf(given)),
		[drawnOf(HEADER_ALONE), drawnOf(ROW_KEYED_AS_A_PART)],
	);

	const asked = (arrange: Given["arrange"]) => apart.map((given): Given => ({ ...given, arrange }));

	it("stacks each segment as long as its value, the partings aside, on one scale every row shares", () => {
		fc.assert(
			fc.property(asked("stacked"), (given) => {
				expect(stackedWrong(given)).toEqual([]);
			}),
			{ examples: [[PARTED], [OTHER_OF_NOTHING]] },
		);
	});

	it("says in its summary what the largest part's share is of, as a pointer says beside each share", () => {
		fc.assert(
			fc.property(apart, (given) => {
				expect(largestShareWrong(given)).toEqual([]);
			}),
			{
				examples: [
					[BELOW_IN_A_SHARE],
					[
						{
							...BELOW_IN_A_SHARE,
							data: {
								...BELOW_IN_A_SHARE.data,
								values: [
									[5, null],
									[2, 4],
								],
							},
						},
					],
				],
			},
		);
	});

	it("draws every bar of shares the whole width, its segments in proportion to their shares", () => {
		fc.assert(
			fc.property(asked("share"), (given) => {
				expect(sharesWrong(given)).toEqual([]);
			}),
			{
				examples: [
					[{ ...PARTED, arrange: "share" }],
					// Found by a law on the way: a row of shares whose one value is the least a float
					// holds, whose width over its value was more than a float holds.
					[
						{
							...PARTED,
							data: { rows: [{ label: "Tiny" }], parts: [{ label: "Kept" }], values: [[5e-324]] },
							arrange: "share",
						},
					],
				],
			},
		);
	});

	it("never stacks a measure that does not add up: each bar side by side is its value's length from zero", () => {
		fc.assert(
			fc.property(apart, (given) => {
				expect(groupedWrong(given)).toEqual([]);
			}),
		);
	});

	it("writes the line naming what it does not draw whole, a count of the rest only after a name", () => {
		fc.assert(
			fc.property(stackCases, (given) => {
				expect(linesUnderCut(chartOf(given))).toEqual([]);
			}),
		);
	});

	it("keeps each row's marks in the parts' order, none over another", () => {
		fc.assert(
			fc.property(apart, (given) => {
				expect(outOfOrder(chartOf(given), given)).toEqual([]);
			}),
		);
	});

	it("paints each part one colour in every row, in its legend and its tooltip: the one the palette rule owes it", () => {
		fc.assert(
			fc.property(apart, (given) => {
				const scene = chartOf(given);
				expect(paintsOff(scene, paintedOf(scene, given))).toEqual([]);
			}),
		);
	});

	it("draws every row and every part given, folds it into Other, or names it as left out", () => {
		fc.assert(
			fc.property(apart, (given) => {
				expect(unaccounted(chartOf(given), given)).toEqual([]);
			}),
		);
	});

	it("names every part a measure that does not add up leaves out past the palette: under its rows, and in its reader's table", () => {
		fc.assert(
			fc.property(pastCases, (given) => {
				expect([...pastUnnamed(given), ...itemsWrong(given)]).toEqual([]);
			}),
		);
	});

	it("folds or leaves out only parts no larger over all rows than every part drawn apart, and draws six apart at most", () => {
		fc.assert(
			fc.property(apart, (given) => {
				expect(foldedWrong(given)).toEqual([]);
			}),
			{ examples: [[NOTHING_DRAWN_APART]] },
		);
	});

	it("draws its rows in the order asked, ties by key, the first that fit, and counts the rest in one line", () => {
		fc.assert(
			fc.property(apart, (given) => {
				expect(rowsWrong(given)).toEqual([]);
			}),
			{ examples: [[ZERO_BESIDE_THE_REST], [TIED_ROWS], [PAST_ALONE]] },
		);
	});

	it("writes a row's total past its bar's end for every row drawn whose total is known, or for none", () => {
		fc.assert(
			fc.property(asked("stacked"), (given) => {
				expect(totalsWrong(given)).toEqual([]);
			}),
		);
	});

	it("gives a pointer one stop a row, its items the parts drawn, each bounded by its own segment", () => {
		fc.assert(
			fc.property(apart, (given) => {
				expect(itemsWrong(given)).toEqual([]);
			}),
		);
	});

	it("draws no colour its legend does not name, at any size: with no room to name them all, it is too small to draw", () => {
		fc.assert(
			fc.property(stackCases, (given) => {
				expect(unnamedColours(chartOf(given), "legend")).toEqual([]);
			}),
			{ examples: [[SEVEN_SMALL]] },
		);
	});

	it("names in its summary every value given that is missing, and every one of zero, by row and part, the first few by name and the rest counted", () => {
		fc.assert(
			fc.property(
				stackCases.filter((given) => given.measure.additive !== false),
				(given) => {
					const owed = missingOwed(given) ?? "";
					expect(chartOf(given).summary.includes(owed)).toBe(true);
					expect(chartOf(given).summary.includes("No value")).toBe(owed !== "");
					const zero = zeroOwed(given) ?? "";
					expect(chartOf(given).summary.includes(zero)).toBe(true);
					expect(/Zero: /u.test(chartOf(given).summary)).toBe(zero !== "");
				},
			),
			{ examples: [[ENDS_IN_A_STOP], [SIDE_BY_SIDE]] },
		);
	});
});
