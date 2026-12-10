import * as fc from "fast-check";
import { expect, it } from "vitest";
import { type Env, renderSvg, type Scene } from "../src/index";
import { ROOMY } from "./arbitraries";
import {
	allBounds,
	type Bounds,
	flat,
	numbersIn,
	outsideOf,
	overlappingTexts,
	pastHeader,
	pastWords,
	sizes,
	stopsOf,
	tokensIn,
} from "./scene";
import { swatchesOff } from "./scene-paints";
import { cutLevels, loneTicks, offRing, offStyle, repeatedTicks } from "./scene-reads";

// The laws every kind of chart keeps, whatever its data and whatever its room. A kind's law
// file hands this its charts and adds only the laws special to the kind, so no kind is held to
// less than another.

/** One chart to check: where it is drawn, and the same chart from its data with nothing unfinite. */
export type Drawn = {
	env: Env;
	/** Height available for marks when the chart reserves space for a header or source. */
	contentHeight?: number;
	draw: () => Scene;
	/** The chart from the same data with every number that is not finite already taken out. */
	settled: () => Scene;
	/**
	 * Whether the data has anything to draw: a finite value, in a row, a point or a series. A
	 * chart with something to draw and room draws it; a chart with nothing is its header alone,
	 * or its header and one muted line that says why.
	 */
	some: boolean;
	/**
	 * Whether the numbers under its plot are a value axis's (a dumbbell's, a scatter's). A chart
	 * over time names its periods there instead, and a histogram its bins' edges, by a law of
	 * its own.
	 */
	valuesUnder?: boolean;
};

/**
 * Whether a chart with something to draw, and the room to draw it, is its header and its words
 * alone. The laws that read marks back from a scene hold of an empty scene with nothing checked,
 * so a kind that wrongly drew nothing would pass them all.
 */
const blank = (drawn: Drawn) =>
	drawn.some &&
	drawn.env.width >= ROOMY &&
	(drawn.contentHeight ?? drawn.env.height) >= ROOMY &&
	pastWords(drawn.draw()).length === 0;

/**
 * Whether a chart with nothing to draw draws something past its header and the line that says
 * why: a mark or a stop.
 */
const drawsFromNothing = (drawn: Drawn) => !drawn.some && pastWords(drawn.draw()).length > 0;

/** Every mark's box that reaches outside the picture, its header's too. */
export const outside = (scene: Scene, env: Pick<Env, "width" | "height" | "measure">): Bounds[] =>
	allBounds(scene, env.measure).filter((box) =>
		outsideOf(box, { x: 0, y: 0, width: env.width, height: env.height }, 0.5),
	);

/** Every stop that holds two items of one key: two values that would share one column of a table. */
export const doubled = (scene: Scene) =>
	stopsOf(scene).filter((stop) => new Set(stop.items.map((i) => i.key)).size < stop.items.length);

/**
 * The line a chart that draws nothing writes where it would be, when it is cut: it says why in
 * its whole words, or not at all, and the chart is then its header alone.
 */
const cutReason = (scene: Scene) =>
	pastWords(scene).length > 0
		? []
		: flat(scene.nodes).flatMap((node) =>
				node.kind === "text" && node.part === "more" && node.full !== undefined ? [node.text] : [],
			);

/**
 * Whether a chart that is its header alone says in its summary that it shows something ("3
 * shown"). A list of what it does not show ("Not shown: …") says no such thing.
 */
const headerAloneShows = (scene: Scene) =>
	pastHeader(scene).length === 0 && /(?<!Not )\bshown\b/u.test(scene.summary);

/** Every stop outside the picture, or with a value it does not say in words. */
const strayStops = (scene: Scene, env: Pick<Env, "width" | "height">) =>
	stopsOf(scene).filter(
		(stop) =>
			stop.x < -0.5 ||
			stop.x > env.width + 0.5 ||
			stop.y < -0.5 ||
			stop.y > env.height + 0.5 ||
			stop.items.some((item) => item.value === ""),
	);

/**
 * An SVG with the host's own words taken out: what its texts and titles say, and the keys and
 * labels made of its names. A row named "N" beside a column named "aN" makes the key "1:NaN";
 * that is a name, not a number that is not one.
 */
export const wordless = (svg: string) =>
	svg.replaceAll(/>[^<]*</gu, "><").replaceAll(/ (?:data-key|aria-label)="[^"]*"/gu, "");

/** The cases every law of a chart runs first: a kind's charts that once broke one. */
type Fixed = { examples: [Drawn][] };

/**
 * The laws of any chart, over the charts an arbitrary makes, and first over the kind's charts
 * that once broke one (`examples`). Call inside a `describe`.
 */
export function sceneLaws(charts: fc.Arbitrary<Drawn>, examples: readonly Drawn[] = []): void {
	const fixed: Fixed = { examples: examples.map((drawn): [Drawn] => [drawn]) };
	pictureLaws(charts, fixed);
	meaningLaws(charts, fixed);
	styleLaws(charts, fixed);
}

/** A chart is a sound picture: all of it inside its size, made of real numbers, the same every time. */
function pictureLaws(charts: fc.Arbitrary<Drawn>, fixed: Fixed): void {
	it("draws what it has when it has the room, never its header alone", () => {
		fc.assert(
			fc.property(charts, (drawn) => {
				expect(blank(drawn)).toBe(false);
			}),
			fixed,
		);
	});

	it("is its header alone, or its header and why, when it has nothing to draw", () => {
		fc.assert(
			fc.property(charts, (drawn) => {
				expect(drawsFromNothing(drawn)).toBe(false);
			}),
			fixed,
		);
	});

	it("draws every mark inside the picture", () => {
		fc.assert(
			fc.property(charts, ({ env, draw }) => {
				expect(outside(draw(), env)).toEqual([]);
			}),
			fixed,
		);
	});

	it("holds no number that is not a number, no colour made of one, and no mark of a negative size", () => {
		fc.assert(
			fc.property(charts, ({ draw }) => {
				const scene = draw();
				expect(numbersIn(scene).every((n) => Number.isFinite(n))).toBe(true);
				// A colour token is read on the stops too, which the picture does not draw.
				expect(tokensIn(scene).filter((token) => /NaN|Infinity|undefined/u.test(token))).toEqual(
					[],
				);
				expect(sizes(scene).every((size) => size >= 0)).toBe(true);
				expect(wordless(renderSvg(scene))).not.toMatch(/NaN|undefined|Infinity/u);
			}),
			fixed,
		);
	});

	it("draws the same picture from the same data", () => {
		fc.assert(
			fc.property(charts, ({ draw }) => {
				expect(JSON.stringify(draw())).toBe(JSON.stringify(draw()));
			}),
			fixed,
		);
	});
}

/** A chart can be read: it says what it shows, no text hides another, and missing is missing. */
function meaningLaws(charts: fc.Arbitrary<Drawn>, fixed: Fixed): void {
	it("says what it shows, in sentences that end", () => {
		fc.assert(
			fc.property(charts, ({ draw }) => {
				expect(draw().summary).toMatch(/\S.*\.$/su);
			}),
			fixed,
		);
	});

	it("says why it draws nothing in whole words, or is its header alone", () => {
		fc.assert(
			fc.property(charts, ({ draw }) => {
				expect(cutReason(draw())).toEqual([]);
			}),
			fixed,
		);
	});

	it("says nothing was shown when it is its header alone", () => {
		fc.assert(
			fc.property(charts, ({ draw }) => {
				expect(headerAloneShows(draw())).toBe(false);
			}),
			fixed,
		);
	});

	it("sets no two texts over each other", () => {
		fc.assert(
			fc.property(charts, ({ env, draw }) => {
				expect(overlappingTexts(draw(), env.measure)).toEqual([]);
			}),
			fixed,
		);
	});

	it("takes a number that is not finite as a missing value", () => {
		fc.assert(
			fc.property(charts, ({ draw, settled }) => {
				expect(JSON.stringify(draw())).toBe(JSON.stringify(settled()));
			}),
			fixed,
		);
	});

	it("gives a pointer only stops inside the picture, each saying its values in words", () => {
		fc.assert(
			fc.property(charts, ({ env, draw }) => {
				const scene = draw();
				expect(strayStops(scene, env)).toEqual([]);
				expect(doubled(scene)).toEqual([]);
			}),
			fixed,
		);
	});
}

/**
 * A chart reads as one of a family: its names and its ticks set as every kind sets them, its dots
 * ringed as every kind rings them, a tooltip's swatch the colour of its mark, and an axis that
 * says each number once and never one alone.
 */
function styleLaws(charts: fc.Arbitrary<Drawn>, fixed: Fixed): void {
	it("sets every name in the name style and every tick in the tick style", () => {
		fc.assert(
			fc.property(charts, ({ draw }) => {
				expect(offStyle(draw())).toEqual([]);
			}),
			fixed,
		);
	});

	it("draws every dot filled with a ring of the surface, or hollow: the surface inside its own colour", () => {
		fc.assert(
			fc.property(charts, ({ draw }) => {
				expect(offRing(draw())).toEqual([]);
			}),
			fixed,
		);
	});

	it("never writes a value tick the same as the one next to it", () => {
		fc.assert(
			fc.property(charts, ({ draw }) => {
				expect(repeatedTicks(draw())).toEqual([]);
			}),
			fixed,
		);
	});

	it("shows a pointer each value in a colour its mark wears", () => {
		fc.assert(
			fc.property(charts, ({ draw }) => {
				expect(swatchesOff(draw())).toEqual([]);
			}),
			fixed,
		);
	});

	it("writes two numbers or more on a value axis, or none: one alone gives no scale", () => {
		fc.assert(
			fc.property(charts, ({ draw, valuesUnder }) => {
				expect(loneTicks(draw(), valuesUnder)).toEqual([]);
			}),
			fixed,
		);
	});
	it("never cuts the number a level is named with: where its words are cut the name gives way, and the value is its last word, whole", () => {
		fc.assert(
			fc.property(charts, ({ draw }) => {
				expect(cutLevels(draw())).toEqual([]);
			}),
			fixed,
		);
	});
}
