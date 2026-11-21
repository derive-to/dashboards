import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
	type Box,
	type MultiplesOptions,
	multiplesChart,
	type Series,
	type TimeTable,
} from "../src/index";
import { cellOf, columnsOf, panelGrid } from "../src/kinds/multiples-grid";
import { headRoom } from "../src/kinds/multiples-head";
import {
	anySlots,
	colors,
	envs,
	headers,
	numbers,
	ROOMY,
	references,
	roomyEnvs,
	settled,
	settledTable,
	tables,
} from "./arbitraries";
import { countsHidden } from "./multiples-left";
import { inRoom, misplaced, noneOverlap, unpanelled } from "./multiples-panels";
import {
	calendarNamed,
	dotsPast,
	endsOff,
	offPanel,
	sharedKeys,
	titlesOf,
	wrongHues,
} from "./multiples-reads";
import { type Drawn, sceneLaws } from "./scene-laws";
import { anyValue, missingIn, missingSaid } from "./time";

/**
 * Small multiples keep every law of a chart for any series (values missing, below zero or not
 * finite, buckets skipped, a period still running or one the data starts late into, a
 * comparison period, a series with its own colour, one that is Other with a colour or not),
 * any references, zero kept or not, any curve, any header and any size; and their own: panels
 * never overlap and stay in their room, every series is either drawn or counted in one line,
 * each panel's line and its comparison period's stand at their values' heights on its panel's
 * scale (one scale for every panel when shared), every panel wears one hue unless its series
 * brings its own or is Other (always grey), no end dot reaches past the picture or into another
 * panel, a pointer finds each point on its own panel's line, a bucket with no title of the
 * host's is named by the calendar, Other is never named highest or lowest, and the summary says
 * what had no value.
 */
/** Any options but how many panels across: what a host asks of any chart, room or none. */
const looks = fc
	.record({
		header: headers,
		shared: fc.boolean(),
		references: fc.array(references, { maxLength: 3 }),
		curve: fc.constantFrom("straight" as const, "smooth" as const, "step" as const),
		zero: fc.boolean(),
		slot: fc.option(anySlots, { nil: undefined }),
	})
	.map(({ header, slot, ...rest }) => ({
		...header,
		...rest,
		...(slot === undefined ? {} : { slot }),
	}));

const options: fc.Arbitrary<MultiplesOptions> = fc
	.record({ look: looks, across: fc.option(fc.integer({ min: 1, max: 8 }), { nil: undefined }) })
	.map(({ look, across }) => ({ ...look, ...(across === undefined ? {} : { across }) }));

/**
 * How a host may mark a series: with its own colour (the shared ones) or not, and now and then
 * as Other, whatever its place.
 */
const marks = fc.record({ color: colors, other: fc.constantFrom(false, false, true) });

/** Series over time, some with their own colour and some marked Other, in any place. */
const marked: fc.Arbitrary<TimeTable> = fc
	.record({ table: tables, marks: fc.array(marks, { minLength: 7, maxLength: 7 }) })
	.map(({ table, marks: chosen }) => ({
		...table,
		series: table.series.map((s, i): Series => {
			const { color, other } = chosen[i] ?? { color: undefined, other: false };
			return { ...s, ...(color === undefined ? {} : { color }), ...(other ? { other } : {}) };
		}),
	}));

/**
 * A few series (four at most), each with a value, in a picture with room for a panel of each
 * side by side: as tall as a roomy picture, and as wide as one for each series. How many panels
 * across is left to the chart: a host who asks for one across may leave some out.
 */
const few = fc
	.record({
		table: marked.filter((t) => t.x.buckets.length > 0),
		count: fc.integer({ min: 1, max: 4 }),
		firsts: fc.array(numbers, { minLength: 4, maxLength: 4 }),
		env: roomyEnvs,
		look: looks,
	})
	.map(({ table, count, firsts, env, look }) => ({
		table: {
			...table,
			series: table.series.slice(0, count).map((s, i) => ({
				...s,
				values: s.values.map((v, j) => (j === 0 && settled(v) === null ? (firsts[i] ?? 1) : v)),
			})),
		},
		env: { ...env, width: Math.max(env.width, count * ROOMY) },
		look,
	}));

const charts = fc.record({ table: marked, env: envs, options });

describe("small multiples", () => {
	sceneLaws(
		charts.map(
			({ table, env, options: chosen }): Drawn => ({
				env,
				some: anyValue(table),
				draw: () => multiplesChart(table, chosen, env),
				settled: () => multiplesChart(settledTable(table), chosen, env),
			}),
		),
	);

	it("draws a panel for the series that reach highest that fit, never hiding a larger one, and names the rest in one line", () => {
		fc.assert(
			fc.property(charts, ({ table, env, options: chosen }) => {
				const scene = multiplesChart(table, chosen, env);
				expect(countsHidden(scene, table)).toBe(true);
			}),
		);
	});

	it("with room for a few series, each with a value, draws a panel of every one and counts none as more", () => {
		fc.assert(
			fc.property(few, ({ table, env, look }) => {
				expect(unpanelled(multiplesChart(table, look, env), table)).toEqual([]);
			}),
		);
	});

	it("stands each panel's line and its comparison period's at their values' heights on its panel's scale, one scale for all when shared, the one its numbers name", () => {
		fc.assert(
			fc.property(charts, ({ table, env, options: chosen }) => {
				const scene = multiplesChart(table, chosen, env);
				expect(misplaced(scene, table, chosen)).toEqual([]);
			}),
		);
	});

	it("draws every panel in one hue, but a series with its own colour in it, and Other with none in grey", () => {
		fc.assert(
			fc.property(charts, ({ table, env, options: chosen }) => {
				const scene = multiplesChart(table, chosen, env);
				expect(wrongHues(scene, table, chosen.slot)).toEqual([]);
			}),
		);
	});

	it("keeps each end dot, its ring included, inside the picture and out of every other panel", () => {
		fc.assert(
			fc.property(charts, ({ table, env, options: chosen }) => {
				expect(dotsPast(multiplesChart(table, chosen, env))).toEqual([]);
			}),
		);
	});

	it("names a bucket the host gave no title (an empty one, or none) by the calendar, in its tooltip and its summary", () => {
		fc.assert(
			fc.property(charts, ({ table, env, options: chosen }) => {
				const draw = (given: TimeTable) => multiplesChart(given, chosen, env);
				const named = calendarNamed(table, draw);
				expect(titlesOf(draw(table))).toEqual(titlesOf(named));
				expect(draw(table).summary).toBe(named.summary);
			}),
		);
	});

	it("names highest and lowest at the end the series its table owes: of two or more, never Other, neither among equals", () => {
		fc.assert(
			fc.property(charts, ({ table, env, options: chosen }) => {
				expect(endsOff(multiplesChart(table, chosen, env).summary, table)).toEqual([]);
			}),
		);
	});

	it("puts each stop on the point it names, in its own panel, under its own key", () => {
		fc.assert(
			fc.property(charts, ({ table, env, options: chosen }) => {
				const scene = multiplesChart(table, chosen, env);
				expect(offPanel(scene, env.measure)).toEqual([]);
				expect(sharedKeys(scene)).toEqual([]);
			}),
		);
	});

	it("says how many series have no value, and how many values are missing inside a series", () => {
		fc.assert(
			fc.property(charts, ({ table, env, options: chosen }) => {
				const scene = multiplesChart(table, chosen, env);
				expect(missingSaid(scene.summary)).toEqual(missingIn(table));
			}),
		);
	});
});

const rooms = fc.record({
	x: fc.integer({ min: 0, max: 80 }),
	y: fc.integer({ min: 0, max: 80 }),
	width: fc.integer({ min: 150, max: 1000 }),
	height: fc.integer({ min: 40, max: 500 }),
});

/** The grid's panels for some series in a room, with how many across asked for when it is. */
function cellsFor(count: number, room: Box, across: number | undefined) {
	const columns = columnsOf(count, room.width, across === undefined ? {} : { across });
	const grid = panelGrid(count, room, { columns, head: headRoom(1) });
	return { grid, boxes: Array.from({ length: grid.shown }, (_v, i) => cellOf(grid, room, i)) };
}

describe("the panels' grid", () => {
	it("never lets two panels overlap, and keeps every panel in its room", () => {
		fc.assert(
			fc.property(
				fc.integer({ min: 1, max: 40 }),
				rooms,
				fc.option(fc.integer({ min: 1, max: 12 }), { nil: undefined }),
				(count, room, across) => {
					const { grid, boxes } = cellsFor(count, room, across);
					expect(noneOverlap(boxes)).toBe(true);
					expect(inRoom(boxes, room)).toBe(true);
					expect(grid.shown).toBeGreaterThanOrEqual(1);
					expect(grid.shown).toBeLessThanOrEqual(count);
				},
			),
		);
	});
});
