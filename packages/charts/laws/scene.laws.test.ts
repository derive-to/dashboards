import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buckets } from "../gallery/time";
import {
	areaChart,
	barChart,
	columnChart,
	type Env,
	gridChart,
	lineChart,
	measure,
	renderSvg,
	type Scene,
	statTile,
	type TimeTable,
	tableMeasure,
} from "../src/index";
import { allBounds, numbersIn, sizes } from "./scene";

/**
 * Whatever the data and whatever the room, a chart is a picture a reader can trust: every mark
 * is inside the picture, every number in it is a number, the same data always draws the same
 * picture, and a pointer finds one stop for every place there is data. The laws hold for every
 * kind of chart, for any series (with values missing, below zero, or all the same), any number
 * of buckets, a period still running or not, and any size from a small tile to a wide page.
 */
const cells = fc.oneof(
	{ weight: 10, arbitrary: fc.integer({ min: -2000, max: 90_000 }) },
	{ weight: 2, arbitrary: fc.constant(null) },
	// A number that is not finite must be taken as missing, never drawn.
	{ weight: 1, arbitrary: fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY) },
);

const ROW = { minLength: 40, maxLength: 40 };

const tables: fc.Arbitrary<TimeTable> = fc
	.record({
		grain: fc.constantFrom("day" as const, "week" as const, "month" as const),
		count: fc.integer({ min: 0, max: 40 }),
		running: fc.boolean(),
		late: fc.boolean(),
		rate: fc.boolean(),
		// Buckets the data skips, by place: a gap a line must not be drawn across.
		skips: fc.array(fc.integer({ min: 1, max: 38 }), { maxLength: 4 }),
		series: fc.array(fc.array(cells, ROW), { minLength: 1, maxLength: 7 }),
		before: fc.option(fc.array(cells, ROW), { nil: undefined }),
		// A name that reads NaN is a fair name, but the law below looks for those words in the SVG.
		names: fc.array(
			fc
				.string({ minLength: 1, maxLength: 28 })
				.filter((name) => !/NaN|undefined|Infinity/u.test(name)),
			{ minLength: 7, maxLength: 7 },
		),
		// Slots as a host might send them: far past the palette, below zero.
		slots: fc.array(fc.integer({ min: -3, max: 20 }), { minLength: 7, maxLength: 7 }),
	})
	.map((given) => {
		const all = buckets("2025-03-09", {
			grain: given.grain,
			count: given.count,
			running: given.running,
		});
		const keep = (i: number) => !given.skips.includes(i);
		const kept = all.buckets.filter((_b, i) => keep(i));
		const [head, ...rest] = kept;
		const marked =
			head === undefined || !given.late || head.partial !== undefined
				? kept
				: [{ ...head, partial: "start" as const }, ...rest];
		const row = (values: readonly (number | null)[]) =>
			values.slice(0, given.count).filter((_v, i) => keep(i));
		return {
			x: { ...all, buckets: marked },
			series: given.series.map((values, i) => ({
				key: `s${String(i)}`,
				label: given.names[i] ?? "",
				slot: given.slots[i] ?? i,
				values: row(values),
				measure: measure("Value", given.rate ? { percent: true } : { currency: "USD" }),
				...(i === 0 && given.before !== undefined ? { previous: row(given.before) } : {}),
			})),
		};
	});

const envs: fc.Arbitrary<Env> = fc
	.record({
		width: fc.integer({ min: 240, max: 1000 }),
		height: fc.integer({ min: 160, max: 520 }),
	})
	.map((size) => ({ ...size, measure: tableMeasure, locale: "en-US" }));

const HEADER = {
	title: "A title long enough that a narrow chart must cut it short",
	subtitle: "And what it shows",
};

const KINDS: Readonly<Record<string, (table: TimeTable, env: Env) => Scene>> = {
	line: (table, env) => lineChart(table, HEADER, env),
	"line, no header": (table, env) => lineChart(table, {}, env),
	"smooth line in focus": (table, env) => lineChart(table, { curve: "smooth", focus: ["s0"] }, env),
	column: (table, env) => columnChart(table, HEADER, env),
	"grouped column": (table, env) => columnChart(table, { arrange: "grouped" }, env),
	"share column": (table, env) => columnChart(table, { arrange: "share" }, env),
	area: (table, env) => areaChart(table, HEADER, env),
	"share area": (table, env) => areaChart(table, { share: true, curve: "smooth" }, env),
	stat: (table, env) =>
		statTile(
			table,
			{ label: "A stat", measure: measure("Value"), value: 1234.5, before: 1000 },
			env,
		),
	bar: (table, env) =>
		barChart(
			table.series.map((s) => ({ label: s.label, value: s.values[0] ?? null, against: 500 })),
			{ ...HEADER, measure: measure("Value") },
			env,
		),
	grid: (table, env) =>
		gridChart(
			{
				rows: table.series.map((s) => s.label),
				columns: table.x.buckets.map((b) => b.label),
				values: table.series.map((s) => s.values),
			},
			{ ...HEADER, measure: measure("Value") },
			env,
		),
};

describe.each(Object.entries(KINDS))("a %s chart", (_name, chart) => {
	it("draws every mark inside the picture", () => {
		fc.assert(
			fc.property(tables, envs, (table, env) => {
				for (const box of allBounds(chart(table, env), env.measure)) {
					expect(box.left).toBeGreaterThanOrEqual(-0.5);
					expect(box.top).toBeGreaterThanOrEqual(-0.5);
					expect(box.right).toBeLessThanOrEqual(env.width + 0.5);
					expect(box.bottom).toBeLessThanOrEqual(env.height + 0.5);
				}
			}),
		);
	});

	it("holds no number that is not a number, and no mark of a negative size", () => {
		fc.assert(
			fc.property(tables, envs, (table, env) => {
				const scene = chart(table, env);
				expect(numbersIn(scene).every((n) => Number.isFinite(n))).toBe(true);
				expect(sizes(scene).every((size) => size >= 0)).toBe(true);
				expect(renderSvg(scene)).not.toMatch(/NaN|undefined|Infinity/u);
			}),
		);
	});

	it("draws the same picture from the same data, and says what it shows", () => {
		fc.assert(
			fc.property(tables, envs, (table, env) => {
				const scene = chart(table, env);
				expect(JSON.stringify(chart(table, env))).toBe(JSON.stringify(scene));
				expect(scene.summary.length).toBeGreaterThan(0);
			}),
		);
	});
});
