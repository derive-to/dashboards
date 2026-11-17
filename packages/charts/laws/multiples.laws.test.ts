import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buckets } from "../gallery/time";
import {
	type Box,
	type Env,
	measure,
	renderSvg,
	type Scene,
	type TimeTable,
	tableMeasure,
} from "../src/index";
import { multiplesChart } from "../src/kinds/multiples";
import { cellOf, panelGrid } from "../src/kinds/multiples-grid";
import { allBounds, numbersIn, sizes } from "./scene";

/**
 * Small multiples, whatever the series and the room: every mark is inside the picture, every
 * number is a number, the same data draws the same picture, panels never overlap and stay in
 * their room, every series is either drawn or counted in "and N more", and a value that is not
 * finite is a missing value: a gap in its line, and nothing a pointer finds.
 */
const cells = fc.oneof(
	{ weight: 8, arbitrary: fc.integer({ min: -2000, max: 90_000 }) },
	{ weight: 1, arbitrary: fc.double({ min: -1e12, max: 1e12, noNaN: true }) },
	{
		weight: 1,
		arbitrary: fc
			.tuple(fc.boolean(), fc.double({ min: 1e-6, max: 1e-3, noNaN: true }))
			.map(([below, size]) => (below ? -size : size)),
	},
	{ weight: 2, arbitrary: fc.constant(null) },
	{
		weight: 1,
		arbitrary: fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
	},
);

const tables: fc.Arbitrary<TimeTable> = fc
	.record({
		grain: fc.constantFrom("day" as const, "week" as const, "month" as const),
		count: fc.integer({ min: 0, max: 30 }),
		running: fc.boolean(),
		series: fc.array(fc.array(cells, { minLength: 30, maxLength: 30 }), {
			minLength: 0,
			maxLength: 24,
		}),
		names: fc.array(fc.string({ minLength: 1, maxLength: 28 }), { minLength: 24, maxLength: 24 }),
	})
	.map((given) => ({
		x: buckets("2025-03-09", { grain: given.grain, count: given.count, running: given.running }),
		series: given.series.map((values, i) => ({
			key: `s${String(i)}`,
			label: given.names[i] ?? "",
			slot: i,
			values: values.slice(0, given.count),
			measure: measure("Value", { whole: true }),
		})),
	}));

const envs: fc.Arbitrary<Env> = fc
	.record({
		width: fc.integer({ min: 120, max: 1600 }),
		height: fc.integer({ min: 80, max: 900 }),
	})
	.map((size) => ({ ...size, measure: tableMeasure, locale: "en-US" }));

const options = fc.record({
	shared: fc.boolean(),
	columns: fc.option(fc.integer({ min: 1, max: 8 }), { nil: undefined }),
	source: fc.option(fc.constant("Source: product analytics"), { nil: undefined }),
});

const HEADER = {
	title: "A title long enough that a narrow chart must cut it short",
	subtitle: "And what it shows",
};

const draw = (
	table: TimeTable,
	env: Env,
	given: { shared: boolean; columns: number | undefined; source: string | undefined },
) =>
	multiplesChart(
		table,
		{
			...HEADER,
			shared: given.shared,
			...(given.columns === undefined ? {} : { columns: given.columns }),
			...(given.source === undefined ? {} : { source: given.source }),
		},
		env,
	);

/** A value as the chart must read it: one that is not finite is missing. */
const clean = (v: number | null) => (v === null || !Number.isFinite(v) ? null : v);

/** The table with every value that is not finite written as a missing one. */
const missing = (table: TimeTable): TimeTable => ({
	x: table.x,
	series: table.series.map((s) => ({ ...s, values: s.values.map((v) => clean(v)) })),
});

/** How many panels a scene draws: one series group each. */
const panelsIn = (scene: Scene) => scene.nodes.filter((n) => n.part === "series").length;

/** The words under the panels that count the series left out. */
const moreTexts = (scene: Scene) =>
	scene.nodes.flatMap((n) => (n.kind === "text" && n.part === "more" ? [n.text] : []));

/**
 * What those words should be for so many series left out: none when every series is drawn, and
 * none when no panel fits at all (there is no room for the line either; the summary counts them).
 */
const wantedMore = (hidden: number, drawn: number) =>
	hidden > 0 && drawn > 0 ? [`and ${String(hidden)} more`] : [];

/** Whether two boxes share no area. */
const apart = (a: Box, b: Box) =>
	a.x + a.width <= b.x + 0.001 ||
	b.x + b.width <= a.x + 0.001 ||
	a.y + a.height <= b.y + 0.001 ||
	b.y + b.height <= a.y + 0.001;

/** Whether no two of some boxes share any area. */
const noneOverlap = (boxes: readonly Box[]) =>
	boxes.every((a, i) => boxes.slice(i + 1).every((b) => apart(a, b)));

/** Whether every box lies across inside the room. */
const across = (boxes: readonly Box[], room: Box) =>
	boxes.every((b) => b.x >= room.x - 0.001 && b.x + b.width <= room.x + room.width + 0.001);

describe("small multiples", () => {
	it("draws every mark inside the picture", () => {
		fc.assert(
			fc.property(tables, envs, options, (table, env, given) => {
				const scene = draw(table, env, given);
				for (const box of allBounds(scene, env.measure)) {
					expect(box.left).toBeGreaterThanOrEqual(-0.5);
					expect(box.top).toBeGreaterThanOrEqual(-0.5);
					expect(box.right).toBeLessThanOrEqual(env.width + 0.5);
					expect(box.bottom).toBeLessThanOrEqual(env.height + 0.5);
				}
				expect(sizes(scene).filter((n) => n < 0)).toEqual([]);
			}),
		);
	});

	it("draws a value that is not finite as a missing value", () => {
		fc.assert(
			fc.property(tables, envs, options, (table, env, given) => {
				expect(JSON.stringify(draw(table, env, given))).toBe(
					JSON.stringify(draw(missing(table), env, given)),
				);
			}),
		);
	});

	it("holds no number that is not a number, in the scene or in its SVG", () => {
		fc.assert(
			fc.property(tables, envs, options, (table, env, given) => {
				const scene = draw(table, env, given);
				expect(numbersIn(scene).every((n) => Number.isFinite(n))).toBe(true);
				expect(renderSvg(scene)).not.toMatch(/NaN|undefined|Infinity/u);
			}),
		);
	});

	it("draws the same picture from the same data, and says what it shows", () => {
		fc.assert(
			fc.property(tables, envs, options, (table, env, given) => {
				const scene = draw(table, env, given);
				expect(JSON.stringify(draw(table, env, given))).toBe(JSON.stringify(scene));
				expect(scene.summary.length).toBeGreaterThan(0);
			}),
		);
	});

	it("draws a panel for each series that fits and counts the rest in words", () => {
		fc.assert(
			fc.property(tables, envs, options, (table, env, given) => {
				const scene = draw(table, env, given);
				const hidden = table.series.length - panelsIn(scene);
				expect(moreTexts(scene)).toEqual(wantedMore(hidden, panelsIn(scene)));
				expect(scene.summary.includes(`${String(hidden)} more series are not drawn`)).toBe(
					hidden > 0,
				);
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

describe("the panels' grid", () => {
	it("never lets two panels overlap, and keeps every panel in its room", () => {
		fc.assert(
			fc.property(
				fc.integer({ min: 1, max: 40 }),
				rooms,
				fc.option(fc.integer({ min: 1, max: 12 }), { nil: undefined }),
				(count, room, columns) => {
					const grid = panelGrid(count, room, columns);
					const boxes = Array.from({ length: grid.shown }, (_v, i) => cellOf(grid, room, i));
					expect(noneOverlap(boxes)).toBe(true);
					expect(across(boxes, room)).toBe(true);
					expect(grid.shown).toBeGreaterThanOrEqual(1);
					expect(grid.shown).toBeLessThanOrEqual(count);
				},
			),
		);
	});
});
