import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { scatterChart } from "../src/index";
import { roomyEnvs } from "./arbitraries";
import { draw, type Given, namedOf, optionsOf, scatters } from "./scatter-cases";
import {
	dots,
	dotsOwed,
	givenSaid,
	legendRows,
	namesNearerOthers,
	namesOverDots,
	namesUnasked,
	offTheirPoints,
	plottable,
	saysWhatItSizes,
	settledPoint,
	sizelessHollow,
	sizesOff,
	unnamedGroups,
} from "./scatter-dots";
import { groupsUntold, paintsAstray } from "./scatter-paints";
import { noValueSaid, stopsOf } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";
import { wideLegendNames } from "./time-reads";

/**
 * A scatter keeps every law of a chart for any points (`scatter-cases.ts`): none, one, many,
 * values missing or not finite, sizes or none, groups past the palette (or some points in
 * none), any palette place for the chart, any palette place or colour of its own for each
 * point, two points with one label and no key, reference lines on either axis, and any dots
 * asked to be named. Besides, a dot is
 * drawn for every point that can be drawn, each at its point's place on one scale per axis and
 * keyed as its point, no name covers a dot or sits nearer another dot than its own, a larger
 * size is never a smaller dot, it says its dots are sized only when they are, wears several
 * colours only beside a legend that names them, keeps the legend to its rows and its names to
 * the legend's cap, writes two numbers or none up each axis, names only the dots asked for,
 * draws a point with no size, or one below zero, in a sized chart hollow at the plain dot's
 * radius, and counts missing values and says what it draws hollow apart from them.
 */

/** The most rows a legend takes, in every kind: the laws' own, never the chart's. */
const LEGEND_ROWS = 2;

/** The same scatter asked to name a list: its own list, or none for a choice. */
const listedOnly = (given: Given): Given => ({
	...given,
	named: typeof given.named === "string" ? [] : given.named,
});

describe("a scatter", () => {
	sceneLaws(
		scatters.map(
			(given): Drawn => ({
				env: given.env,
				draw: () => draw(given),
				settled: () => draw({ ...given, points: given.points.map((p) => settledPoint(p)) }),
				some: plottable(given.points).length > 0,
				valuesUnder: true,
			}),
		),
	);

	it("draws a dot and a stop for every point that has both values, or none with no room", () => {
		fc.assert(
			fc.property(scatters, (given) => {
				const scene = draw(given);
				const drawn = dots(scene).length;
				expect(stopsOf(scene)).toHaveLength(drawn);
				expect(dotsOwed(given.points, given.env)).toContain(drawn);
			}),
		);
	});

	it("never lets a name cover a dot", () => {
		fc.assert(
			fc.property(scatters, (given) => {
				const scene = draw(given);
				expect(namesOverDots(scene, given.env)).toEqual([]);
			}),
		);
	});

	it("never sets a name nearer another dot than its own", () => {
		fc.assert(
			fc.property(scatters, (given) => {
				const scene = draw(given);
				expect(namesNearerOthers(scene, given.env)).toEqual([]);
			}),
		);
	});

	it("draws its dots, when it says they are sized, each as wide as its size on one scale: larger never smaller, and sizes that differ never alike", () => {
		fc.assert(
			fc.property(scatters, (given) => {
				const sized = { ...optionsOf(given), size: given.y, named: [] };
				const scene = scatterChart(given.points, sized, given.env);
				expect(sizesOff(scene, given.points)).toEqual([]);
			}),
		);
	});

	it("draws every dot one size unless it says they are sized", () => {
		fc.assert(
			fc.property(scatters, (given) => {
				const scene = scatterChart(given.points, { ...optionsOf(given), size: given.y }, given.env);
				expect(saysWhatItSizes(scene)).toBe(true);
			}),
		);
	});

	it("draws each dot at its point's place, on one scale per axis, the one that axis numbers, keyed as its point", () => {
		fc.assert(
			fc.property(scatters, (given) => {
				const scene = draw(given);
				const axes = {
					x: { reads: given.x, levels: given.xs.map((r) => r.value) },
					y: { reads: given.y, levels: given.ys.map((r) => r.value) },
				};
				expect(offTheirPoints(scene, given.points, axes)).toEqual([]);
			}),
		);
	});

	it("keeps the legend to its rows, and each name in it to the legend's cap", () => {
		fc.assert(
			fc.property(scatters, (given) => {
				const scene = draw(given);
				expect(legendRows(scene)).toBeLessThanOrEqual(LEGEND_ROWS);
				expect(wideLegendNames(scene, given.env.measure)).toEqual([]);
			}),
		);
	});

	it("wears several colours only beside a legend that names them", () => {
		fc.assert(
			fc.property(scatters, (given) => {
				const scene = draw(given);
				expect(unnamedGroups(scene)).toBe(false);
			}),
		);
	});

	it("paints each dot as its points owe: its group's colour beside a legend, grey in no group; with no groups told apart, the chart's own", () => {
		fc.assert(
			fc.property(scatters, (given) => {
				expect(paintsAstray(draw(given), given.points, given.slot)).toEqual([]);
			}),
		);
	});

	it("tells two groups or more apart beside a legend when it has the room", () => {
		fc.assert(
			fc.property(scatters, roomyEnvs, (given, env) => {
				const roomy = { ...given, env, header: {} };
				expect(groupsUntold(draw(roomy), roomy.points)).toBe(false);
			}),
		);
	});

	it("names only the dots it is asked to name, when they are listed", () => {
		fc.assert(
			fc.property(scatters, (given) => {
				const listed = listedOnly(given);
				const scene = scatterChart(given.points, optionsOf(listed), given.env);
				expect(namesUnasked(scene, listed.points, namedOf(listed))).toEqual([]);
			}),
		);
	});

	it("draws a sized chart's point with no size, or one below zero, hollow at the plain dot's radius, and says it apart from no value", () => {
		fc.assert(
			fc.property(scatters, (given) => {
				const sized = { ...optionsOf(given), size: given.y, named: [] };
				const scene = scatterChart(given.points, sized, given.env);
				expect(sizelessHollow(scene, given.points)).toEqual([]);
			}),
		);
	});

	it("opens its summary with the points it was given, and counts those with a missing value", () => {
		fc.assert(
			fc.property(scatters, (given) => {
				const { summary } = draw(given);
				const left = given.points.length - plottable(given.points).length;
				expect(summary).toContain(givenSaid(given.points.length));
				expect(noValueSaid(summary, "point")).toBe(left);
			}),
		);
	});
});
