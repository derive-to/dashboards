import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { keyOf, measure, type Scene, SURFACE, swarmChart, tableMeasure } from "../src/index";
import { settled } from "./arbitraries";
import { namesOverDots } from "./scatter-dots";
import { areasOff } from "./scatter-sizes";
import { noValueSaid } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";
import { draw, focusOf, type Given, swarms, uniquely } from "./swarm-cases";
import {
	dots,
	dotsOwed,
	namesUnasked,
	outsidePlot,
	paintsAstray,
	plottable,
	rowsCrossed,
	touching,
	uncounted,
} from "./swarm-dots";
import { focusFolded, offTheirMiddles } from "./swarm-held";
import { hollowAstray, keyAstray } from "./swarm-key";
import { dashedAstray, lanesAstray } from "./swarm-lanes";

/**
 * A swarm keeps every law of a chart for any points (`swarm-cases.ts`): none, one, many, a crowd
 * or a throng far more than its rows hold one a dot, values missing or NaN, sizes or none,
 * groups or none or some in none, any focus, its ends named or not, one colour or one per row.
 * Besides, every dot sits across at the middle value of what it holds on the axis it writes, no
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

/** Each filled dot of one point that shows a size, with that point's size. */
function sizedDots(scene: Scene, given: Given) {
	if (!scene.summary.includes("sized by")) return [];
	const sizes = new Map(
		given.points.flatMap((p) => {
			const size = settled(p.size ?? null);
			return size === null || size < 0 ? [] : [[keyOf(p), size] as const];
		}),
	);
	return dots(scene).flatMap((dot) => {
		const size = sizes.get(dot.key ?? "");
		return size === undefined || dot.fill === SURFACE ? [] : [{ size, r: dot.r }];
	});
}

/** A swarm whose lane for its median's words once went unused. */
const LANE_UNUSED: Given = {
	points: [55_759, 38_648, 0, 55_759].map((value, i) => ({
		key: `#${String(i)}`,
		label: "",
		value,
		group: "Group 7 with a longish name",
	})),
	env: { width: 314, height: 91, measure: tableMeasure, locale: "en-US" },
	header: {},
	measure: measure("Value", { percent: true }),
	sized: true,
	focus: [],
	label: "focus",
	colors: "one",
	slot: 0,
};

/** The least radius of a sized dot, as the laws state it. */
const LEAST = 2.5;

describe("a swarm", () => {
	sceneLaws(
		swarms.map(
			(given): Drawn => ({
				env: given.env,
				draw: () => draw(given),
				settled: () => draw(settledOf(given)),
				some: plottable(given.points).length > 0,
				valuesUnder: true,
			}),
		),
	);

	it("draws each sized dot's area in proportion to its size up to the largest, never under a least radius", () => {
		fc.assert(
			fc.property(swarms, (some) => {
				const given = uniquely(some);
				expect(areasOff(sizedDots(draw(given), given), LEAST)).toEqual([]);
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

	it("says what it draws hollow apart from what has no value: the points with no size counted, a size below zero said so", () => {
		fc.assert(
			fc.property(swarms, (some) => {
				const given = uniquely(some);
				expect(hollowAstray(draw(given), given.points)).toEqual([]);
			}),
		);
	});

	it("draws each dot across at the middle value of the points it holds, on the one scale its axis numbers", () => {
		fc.assert(
			fc.property(swarms, (some) => {
				const given = uniquely(some);
				const scene = draw(given);
				const owed = dotsOwed(scene, given.points);
				expect(offTheirMiddles(scene, given.points, { owed, measure: given.measure })).toEqual([]);
			}),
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

	it("holds every point it was given in exactly one dot's count, or counts it as having no value or in a row left out", () => {
		fc.assert(
			fc.property(swarms, (given) => {
				const scene = draw(given);
				expect(uncounted(scene, given.points, given.env)).toEqual([]);
				expect(noValueSaid(scene.summary, "point")).toBe(
					given.points.length - plottable(given.points).length,
				);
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

	it("names every row's median over its line or none, keeps a lane over its rows only for those names, and says what the lines are under the plot only when it names none", () => {
		fc.assert(
			fc.property(swarms, (given) => {
				const scene = draw(given);
				expect(lanesAstray(scene, given)).toEqual([]);
				expect(dashedAstray(scene)).toEqual([]);
			}),
			// Found by a fresh seed: a lane kept over the row for its median's words, which then
			// found no place clear of the dots piled under it.
			{ examples: [[LANE_UNUSED]] },
		);
	});

	it("writes no dot's value to build the picture: ten times the points writes no more", () => {
		const built = (count: number) => {
			let written = 0;
			const own = measure("Score");
			const counting = {
				...own,
				text: (value: number) => {
					written += 1;
					return own.text(value);
				},
			};
			const points = Array.from({ length: count }, (_v, i) => ({
				label: `P${String(i)}`,
				value: (i * 7919) % 100,
			}));
			const scene = swarmChart(
				points,
				{ measure: counting },
				{ width: 640, height: 320, measure: tableMeasure },
			);
			const drawing = written;
			const items = scene.hover?.stops.reduce((n, stop) => n + stop.items.length, 0) ?? 0;
			return { drawing, read: written - drawing, items };
		};
		const few = built(80);
		const many = built(800);
		expect(many.drawing).toBeLessThanOrEqual(few.drawing + 3);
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
