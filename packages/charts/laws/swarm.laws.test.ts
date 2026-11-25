import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { keyOf, measure, swarmChart, tableMeasure } from "../src/index";
import { envs, settled } from "./arbitraries";
import { writesOf } from "./counting";
import { sized } from "./every-kind-cases";
import { namesOverDots } from "./scatter-dots";
import { areasOff } from "./scatter-sizes";
import { type Drawn, sceneLaws } from "./scene-laws";
import { draw, focusOf, type Given, swarms, uniquely } from "./swarm-cases";
import {
	dotsOwed,
	LEAST,
	namesUnasked,
	outsidePlot,
	paintsAstray,
	plottable,
	ringsWider,
	rowsCrossed,
	sizedDots,
	touching,
	uncounted,
	unvaluedAstray,
} from "./swarm-dots";
import { focusFolded, offTheirMiddles } from "./swarm-held";
import { footCut, hollowAstray, keyAstray } from "./swarm-key";
import { dashedAstray, lanesAstray, layoutFor } from "./swarm-lanes";
import { axisAstray, heldAstray } from "./swarm-reach";
import { firstFour } from "./whole-reads";

/**
 * A swarm keeps every law of a chart for any points (`swarm-cases.ts`): none, one, many, a crowd
 * or a throng far more than its rows hold one a dot, values missing or NaN, sizes or none,
 * groups or none or some in none, any focus, its ends named or not, one colour or one per row.
 * Besides, every dot sits across at the middle of the values it holds on the axis it writes, and
 * holds each of them under it, the lowest and the highest too, on an axis that runs no further
 * than its values (or zero); no
 * two dots ever touch, every dot lies inside the plot and inside its own row and no two rows
 * overlap, a sized dot's area is in proportion to its size up to the largest, never under a
 * least radius, what it draws hollow is said apart from what has no value,
 * the same points in any order draw the same picture, every point given is in exactly
 * one dot's count or is counted as not drawn, a point in focus stands alone, colours follow the
 * focus and the rows, only the dots asked for are named and no name covers a dot, every row's
 * median is named or none is and a lane is kept over the rows only for those names, the line
 * under the plot says what the dashed lines are only when none is named, and placing
 * 800 points stays fast.
 */

/** Names for points, in an order the law shuffles. */
const NAMES = ["Acme", "Beta", "Cora", "Dune", "Echo", "Fern", "Gale", "Hale", "Iris"];

/**
 * An odd count of points whose values a float cannot tell apart, given as decimal text: one
 * whole part past a float's digits, each a different hundredth, named in any order.
 */
const pastFloats = fc
	.uniqueArray(fc.integer({ min: 1, max: 99 }), { minLength: 3, maxLength: 9 })
	.filter((cents) => cents.length % 2 === 1)
	.chain((cents) =>
		fc
			.shuffledSubarray(NAMES.slice(0, cents.length), {
				minLength: cents.length,
				maxLength: cents.length,
			})
			.map((names) =>
				cents.map((cent, i) => ({
					label: names[i] ?? "",
					cent,
					value: `12345678901234567.${String(cent).padStart(2, "0")}`,
				})),
			),
	);

/** A swarm's points as the spec once found them: their names and their order hid the median. */
const BY_NAME = [
	{ label: "Acme", cent: 97, value: "12345678901234567.97" },
	{ label: "Beta", cent: 89, value: "12345678901234567.89" },
	{ label: "Cora", cent: 91, value: "12345678901234567.91" },
];

/** What the fixed cases share, unless they say otherwise: no header, no sizes, no focus, one colour. */
const BASE = {
	header: {},
	sized: false,
	focus: [],
	label: "focus",
	colors: "one",
	slot: 0,
} as const satisfies Partial<Given>;

/** Two thousand points in a card: each dot a handful, the tails' dots rings that hold fewer. */
const THRONG: Given = {
	...BASE,
	points: Array.from({ length: 2000 }, (_v, i) => ({
		key: `a${String(i)}`,
		label: `Account ${String(i)}`,
		value: ((i * 7919) % 1000) / 10 + ((i * 104_729) % 997) / 20,
		group: ["Pro", "Team", "Starter"][i % 3] ?? "Pro",
	})),
	env: sized(640, 300),
	measure: measure("Health score"),
	label: "ends",
};

/** Whole scores, as a health score is. */
const SCORE = measure("Health score", { whole: true });

/** The measure the law of values past a float's digits writes them in. */
const DOLLARS = measure("Revenue", { currency: "USD" });

/** A value as the measure writes its digits. */
const inDollars = (digits: string) => DOLLARS.exact?.(digits) ?? digits;

/**
 * What a summary owes of an odd count of points past a float's digits, worked out from their
 * hundredths: the middle one's value as its median, and the lowest and highest by name.
 */
function endsOwed(points: readonly { label: string; cent: number; value: string }[]): string[] {
	const ranked = points.toSorted((a, b) => a.cent - b.cent);
	const middle = ranked[(ranked.length - 1) / 2];
	const [low, high] = [ranked[0], ranked.at(-1)];
	if (middle === undefined || low === undefined || high === undefined) return ["no points"];
	return [
		`Median: ${inDollars(middle.value)}`,
		`Lowest: ${low.label}, ${inDollars(low.value)}`,
		`Highest: ${high.label}, ${inDollars(high.value)}`,
	];
}

/** Whole scores, few enough that points often tie at an end, each point named and keyed by its place. */
const scores = fc
	.array(fc.integer({ min: 0, max: 4 }), { minLength: 2, maxLength: 12 })
	.map((values) =>
		values.map((value, i) => ({ key: `p${String(i)}`, label: `P${String(i)}`, value })),
	);

/**
 * What a summary owes of whole scores at its ends: each end's point by name, or, where points
 * tie there, the end's value and those points in the order of their keys, the first four named;
 * neither when every point reads alike, which the median says.
 */
function tiedEndsOwed(points: readonly { key: string; label: string; value: number }[]): string[] {
	const values = points.map((p) => p.value);
	const said = (what: string, value: number) => {
		const at = points
			.filter((p) => p.value === value)
			.toSorted((a, b) => (a.key < b.key ? -1 : 1))
			.map((p) => p.label);
		return at.length === 1
			? `${what}: ${at.join("")}, ${String(value)}`
			: `${what}: ${String(value)} (${firstFour(at)})`;
	};
	const [low, high] = [Math.min(...values), Math.max(...values)];
	return low === high ? [] : [said("Lowest", low), said("Highest", high)];
}

/** The sentences of a summary that say its ends. */
const endsIn = (summary: string) => summary.match(/(?:Lowest|Highest): [^.]*/gu) ?? [];

/** The points of a swarm with every value that is not finite taken as missing. */
const settledOf = (given: Given): Given => ({
	...given,
	points: given.points.map((p) => ({
		...p,
		value: settled(p.value),
		...(p.size === undefined ? {} : { size: settled(p.size) }),
	})),
});

/** The same swarm, its points in another order, the same points in focus. */
function reordered(given: Given, order: readonly number[]): Given {
	const moved = given.points
		.map((_p, i) => ({ i, at: order[i] ?? i }))
		.toSorted((a, b) => a.at - b.at || a.i - b.i)
		.map(({ i }) => i);
	const placeOf = new Map(moved.map((from, to) => [from, to]));
	return {
		...given,
		points: moved.flatMap((i) => given.points[i] ?? []),
		focus: given.focus.map((i) => placeOf.get(i) ?? i),
	};
}

/** Each point's size by its key, for a point with a size at zero or above. */
const sizesOf = (given: Given) =>
	new Map(
		given.points.flatMap((p) => {
			const size = settled(p.size ?? null);
			return size === null || size < 0 ? [] : [[keyOf(p), size] as const];
		}),
	);

/** A swarm whose lane for its median's words once went unused. */
const LANE_UNUSED: Given = {
	...BASE,
	points: [55_759, 38_648, 0, 55_759].map((value, i) => ({
		key: `#${String(i)}`,
		label: "",
		value,
		group: "Group 7 with a longish name",
	})),
	env: sized(314, 91),
	measure: measure("Value", { percent: true }),
	sized: true,
};

/** A number from a seed, the next seed after it, as a plain congruence: no clock and no chance. */
const stepSeed = (seed: number) => (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;

/** Values from 0 to 100 bunched round 50, from a seed: the mean of six even draws. */
function bunched(count: number, seed: number): number[] {
	let at = seed;
	return Array.from({ length: count }, () => {
		let sum = 0;
		for (let i = 0; i < 6; i++) {
			at = stepSeed(at);
			sum += at / 4_294_967_296;
		}
		return Math.round((sum / 6) * 1000) / 10;
	});
}

/** Three rows of 103, 57 and 31 scores in a card 240 wide: the lines once stayed with no words. */
const MEDIANS_UNSAID: Given = {
	...BASE,
	points: bunched(191, 11).map((value, i) => ({
		key: `k${String(i)}`,
		label: `A${String(i)}`,
		value,
		group: i < 103 ? "Starter" : i < 160 ? "Growth" : "Pro",
	})),
	env: sized(240, 140),
	measure: measure("Score"),
};

/** Two hundred and forty-two points all of one value in three groups, their ends named. */
const ONE_VALUE: Given = {
	...BASE,
	points: Array.from({ length: 242 }, (_v, i) => ({
		key: `c${String(i)}`,
		label: `C${String(i)}`,
		value: 0,
		group: `G${String(i % 3)}`,
	})),
	env: sized(191, 216),
	measure: measure("Score"),
	label: "ends",
};

/** Five accounts sized by a measure of a long name, one with no size, one below zero, one with no value, in a narrow card. */
const RINGS_NARROW: Given = {
	...BASE,
	points: [
		{ key: "a", label: "Amber Labs", value: 12, size: 2586, group: "Pro" },
		{ key: "b", label: "Birch Works", value: 29, size: null, group: "Pro" },
		{ key: "c", label: "Cobalt Freight", value: 64, size: -900, group: "Team" },
		{ key: "d", label: "Delta", value: null, size: 50, group: "Team" },
		{ key: "e", label: "Ember", value: 44, size: 12_000, group: "Team" },
	],
	env: sized(200, 200),
	measure: measure("Monthly recurring revenue", { currency: "USD" }),
	sized: true,
};

/** The same two thousand accounts in a card too narrow to say whole that each dot is ten of them. */
const THRONG_NARROW: Given = { ...THRONG, env: sized(180, 160), label: "focus" };

/** A number from a seed, the next seed after it: a fixed spread of values with no clock or chance. */
const nextSeed = (seed: number) => (seed * 16_807) % 2_147_483_647;

/** Three thousand scores spread round 50, from −11 to 106, in two rows: on a phone, handfuls. */
const PHONE_THRONG: Given = {
	...BASE,
	points: Array.from({ length: 3000 }, (_v, i) => {
		const a = nextSeed(11 + 2 * i) / 2_147_483_647;
		const b = nextSeed(nextSeed(11 + 2 * i)) / 2_147_483_647;
		const spread = Math.sqrt(-2 * Math.log(a + 1e-12)) * Math.cos(2 * Math.PI * b);
		return {
			key: `p${String(i)}`,
			label: `Point ${String(i)}`,
			value: Math.round(50 + spread * 15),
			group: i % 2 === 0 ? "B" : "A",
		};
	}),
	env: sized(343, 320),
	measure: measure("Sessions"),
	focus: [5],
};

/**
 * Nine points in seven rows, one sized far past the rest, in a card 377 by 309: the line under
 * the axis made room for the key's larger dot as the rows drew it with their lanes, then the
 * rows gave their lanes up in the shorter height and drew it larger, and the key's dot hung
 * past the foot of the picture.
 */
const KEY_GROWN: Given = {
	...BASE,
	points: [
		{ label: "", value: 0, group: "Group 2" },
		{ key: "#1", label: "", value: 0, group: "Group 6" },
		{ key: "#2", label: "", value: 0, size: 0, group: "Group 6" },
		{ key: "#3", label: "", value: 0, group: "Group 1 with a longish name" },
		{ key: "#4", label: "", value: 0, group: "Group 7 with a longish name" },
		{ key: "#5", label: "", value: 0, group: "Group 5" },
		{ key: "#6", label: "", value: 0, size: 1, group: "Group 3" },
		{ key: "#7", label: "", value: 0, group: "Group 8" },
		{ key: "#8", label: "", value: 1, size: 1300, group: "Group 6" },
	],
	env: sized(377, 309),
	header: { title: "A title" },
	measure: measure("Value", { whole: true }),
	sized: true,
};

/** A swarm as the laws of every chart read it. */
const drawnOf = (given: Given): Drawn => ({
	env: given.env,
	draw: () => draw(given),
	settled: () => draw(settledOf(given)),
	some: plottable(given.points).length > 0,
	valuesUnder: true,
});

describe("a swarm", () => {
	sceneLaws(
		swarms.map((given) => drawnOf(given)),
		[drawnOf(KEY_GROWN)],
	);

	it("draws each sized dot's area in proportion to its size up to the largest, never under a least radius", () => {
		fc.assert(
			fc.property(swarms, (some) => {
				const given = uniquely(some);
				expect(areasOff(sizedDots(draw(given), sizesOf(given)), LEAST)).toEqual([]);
			}),
		);
	});

	it("keys a sized swarm's dot area under its axis: two dots told apart, of its own sizes, clear of every word and dot, the size named after them", () => {
		fc.assert(
			fc.property(swarms, (given) => {
				const at = { env: given.env, name: given.measure.label };
				expect(keyAstray(draw(given), at)).toEqual([]);
			}),
		);
	});

	it("writes the line under its axis (a sized swarm's key, how many points a dot is) whole, or its shorter words, or none: never cut", () => {
		fc.assert(
			fc.property(swarms, (given) => {
				expect(footCut(draw(given))).toEqual([]);
			}),
			// A size with a long name, a dot with no size and one below zero, in a narrow card: the
			// ring's words were cut to "no Monthly r…". Two thousand accounts in a card 180 wide:
			// "Each dot is 10 accounts" was cut to "Each dot is 10…".
			{ examples: [[RINGS_NARROW], [THRONG_NARROW]] },
		);
	});

	it("says what it draws hollow apart from what has no value: the points with no size counted, a size below zero said so", () => {
		fc.assert(
			fc.property(swarms, (some) => {
				const given = uniquely(some);
				expect(hollowAstray(draw(given), given.points)).toEqual([]);
			}),
		);
	});

	it("draws each dot across at the middle of the values of the points it holds, on the one scale its axis numbers", () => {
		fc.assert(
			fc.property(swarms, (some) => {
				const given = uniquely(some);
				const scene = draw(given);
				const owed = dotsOwed(scene, given.points);
				const across = { x: layoutFor(given).x, width: 2 * LEAST };
				expect(
					offTheirMiddles(scene, given.points, { owed, measure: given.measure, across }),
				).toEqual([]);
			}),
		);
	});

	it("holds every point under the dot that stands for it, the lowest and the highest too, on an axis that runs no further than its values or zero", () => {
		fc.assert(
			fc.property(swarms, (given) => {
				const scene = draw(given);
				expect(heldAstray(scene, given)).toEqual([]);
				expect(axisAstray(scene, given)).toEqual([]);
			}),
			// On a phone, the handfuls at the ends of three thousand points were drawn far in from
			// the lowest and the highest, and the axis ran to 200 for values up to 106.
			{ examples: [[PHONE_THRONG]] },
		);
	});

	it("never lets two dots touch, however many points it is given", () => {
		fc.assert(
			fc.property(swarms, (given) => {
				expect(touching(draw(given))).toEqual([]);
			}),
		);
	});

	it("draws every dot whole inside the plot and inside its own row, and no two rows overlap", () => {
		fc.assert(
			fc.property(swarms, (given) => {
				const scene = draw(given);
				expect(outsidePlot(scene)).toEqual([]);
				expect(rowsCrossed(scene)).toEqual([]);
			}),
		);
	});

	it("says the median, the lowest and the highest of values a float cannot tell apart by their digits, whatever the points are named", () => {
		fc.assert(
			fc.property(pastFloats, (points) => {
				// A swarm takes only a point's own keys: the hundredths are the law's.
				const given = points.map(({ cent: _cent, ...point }) => point);
				const { summary } = swarmChart(given, { measure: DOLLARS }, sized(640, 240));
				for (const said of endsOwed(points)) expect(summary).toContain(said);
			}),
			{ examples: [[BY_NAME]] },
		);
	});

	it("says the lowest and the highest whenever they read apart: by name, or by value and every point tied there", () => {
		fc.assert(
			fc.property(scores, (points) => {
				const { summary } = swarmChart(points, { measure: SCORE }, sized(640, 240));
				expect(endsIn(summary)).toEqual(tiedEndsOwed(points));
			}),
		);
	});

	it("draws a ring that holds fewer points no wider than a full dot", () => {
		fc.assert(
			fc.property(swarms, (given) => {
				expect(ringsWider(draw(given))).toEqual([]);
			}),
			{ examples: [[THRONG]] },
		);
	});

	it("draws the same picture from the same points in any order", () => {
		fc.assert(
			fc.property(
				swarms,
				fc.array(fc.double({ noNaN: true }), { maxLength: 320 }),
				(given, order) => {
					expect(JSON.stringify(draw(reordered(given, order)))).toBe(JSON.stringify(draw(given)));
				},
			),
		);
	});

	it("draws the same picture at a size whatever sizes the same points were drawn at before", () => {
		fc.assert(
			fc.property(swarms, envs, (given, before) => {
				const fresh = draw({ ...given, points: given.points.map((p) => ({ ...p })) });
				draw({ ...given, env: before });
				expect(JSON.stringify(draw(given))).toBe(JSON.stringify(fresh));
			}),
			// Points all of one value with their ends named: in a short card the ends cannot stand
			// alone, and in a taller one they can, so a search started from the short card's
			// handful must still find they can.
			{ examples: [[ONE_VALUE, { ...ONE_VALUE.env, width: 545, height: 153 }]] },
		);
	});

	it("holds every point it was given in exactly one dot's count, or counts it as having no value or in a row left out", () => {
		fc.assert(
			fc.property(swarms, (given) => {
				const scene = draw(given);
				expect(uncounted(scene, given.points, given.env)).toEqual([]);
			}),
		);
	});

	it("names each point with no value: the first few in the summary in the order of their keys, the rest counted, and every one a row of the reader's table", () => {
		fc.assert(
			fc.property(swarms, (given) => {
				expect(unvaluedAstray(draw(given), given.points)).toEqual([]);
			}),
		);
	});

	it("draws a point in focus as its own dot, folded only when its row can draw no point alone", () => {
		fc.assert(
			fc.property(swarms, (given) => {
				expect(focusFolded(draw(given), focusOf(given), given.points)).toEqual([]);
			}),
		);
	});

	it("paints out of focus grey, and in one colour or one per row as asked", () => {
		fc.assert(
			fc.property(swarms, (given) => {
				const at = { focus: focusOf(given), slot: given.slot, byRow: given.colors === "group" };
				expect(paintsAstray(draw(given), at)).toEqual([]);
			}),
		);
	});

	it("names only the dots in focus, or the ends when asked, and never over a dot", () => {
		fc.assert(
			fc.property(swarms, (given) => {
				const scene = draw(given);
				expect(
					namesUnasked(scene, { focus: focusOf(given), ends: given.label === "ends" }),
				).toEqual([]);
				expect(namesOverDots(scene, given.env)).toEqual([]);
			}),
		);
	});

	it("names every row's median over its line or none, keeps a lane over its rows only for those names, says what the lines are under the plot only when it names none, and draws no line it does not say", () => {
		fc.assert(
			fc.property(swarms, (given) => {
				const scene = draw(given);
				expect(lanesAstray(scene, given)).toEqual([]);
				expect(dashedAstray(scene)).toEqual([]);
			}),
			// Found by a fresh seed: a lane kept over the row for its median's words, which then
			// found no place clear of the dots piled under it. And dashed lines in a narrow card
			// whose line under the plot had no room to say what they are.
			{ examples: [[LANE_UNUSED], [MEDIANS_UNSAID]] },
		);
	});

	it("writes no dot's value to build the picture: ten times the points writes no more", () => {
		const env = { width: 640, height: 320, measure: tableMeasure };
		const built = (count: number) => {
			const points = Array.from({ length: count }, (_v, i) => ({
				label: `P${String(i)}`,
				value: (i * 7919) % 100,
			}));
			return writesOf((of) => swarmChart(points, { measure: of }, env), measure("Score"));
		};
		const few = built(80);
		const many = built(800);
		expect(many.built).toBeLessThanOrEqual(few.built + 3);
		// A handful's span writes its two ends; a dot of one point, its one value.
		expect(many.read).toBeLessThanOrEqual(2 * many.items);
	});

	it("places 800 points in a row in well under a frame's budget of a tenth of a second", () => {
		const points = Array.from({ length: 800 }, (_v, i) => ({
			key: `p${String(i)}`,
			label: `Point ${String(i)}`,
			value: Math.round(50 + 30 * Math.sin(i * 12.9898) * Math.cos(i * 4.1414)),
			group: `Team ${String(i % 4)}`,
		}));
		const env = { width: 640, height: 400, measure: tableMeasure };
		const time = () => {
			const start = performance.now();
			swarmChart(points, { measure: measure("Score") }, env);
			return performance.now() - start;
		};
		time();
		// The least of several runs: a busy machine only ever adds time to a run.
		const least = Math.min(...Array.from({ length: 5 }, () => time()));
		expect(least).toBeLessThan(100);
	});
});
