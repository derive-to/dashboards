import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type Curve,
	type Env,
	type EventMark,
	type Header,
	measure,
	type Naming,
	type Reference,
	type Scene,
	type TimeTable,
	tableMeasure,
	timeBuckets,
} from "../src/index";
import {
	anySlots,
	envs,
	headers,
	names,
	references,
	settled,
	settledTable,
	tables,
} from "./arbitraries";
import { noValueSaid } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";
import { paintsOff } from "./scene-reads";
import {
	columnsOff,
	emptyTitles,
	paintedSeries,
	unnamedColours,
	wideLegendNames,
} from "./time-reads";

// What the laws of the charts over time share (lines, columns, areas): how a chart is asked to
// look, the charts an arbitrary makes, the base laws run over each way of drawing a kind, and
// the laws of names. The laws of shares, which columns and areas both keep, are in
// `time-shares.ts`. Each kind's own file adds its own laws.

/** What a chart is read against in the ways drawn "with notes", the same in every run: a goal with a name long enough to cut, and a launch. */
export const NOTES = {
	references: [{ value: 4000, label: "A goal with a long name to cut" }],
	events: [{ at: Date.parse("2025-04-01T00:00:00Z"), label: "A launch" }],
};

/**
 * How a chart is asked to look: where its series are named, its curve, a line's wash and zero,
 * and what it is read against (levels and marked moments, any number and any name).
 */
type Look = {
	naming?: Naming;
	curve: Curve;
	wash?: boolean;
	zero: boolean;
	references?: Reference[];
	events?: EventMark[];
};

/** A moment a host marks: any time from before the first bucket to past the last, under any name. */
const moments: fc.Arbitrary<EventMark> = fc.record({
	at: fc.integer({
		min: Date.parse("2025-01-01T00:00:00Z"),
		max: Date.parse("2028-09-01T00:00:00Z"),
	}),
	label: names,
});

const looks: fc.Arbitrary<Look> = fc.record(
	{
		naming: fc.constantFrom<Naming>("end", "legend", "none"),
		curve: fc.constantFrom<Curve>("straight", "smooth", "step"),
		wash: fc.boolean(),
		zero: fc.boolean(),
		references: fc.array(references, { maxLength: 2 }),
		events: fc.array(moments, { maxLength: 2 }),
	},
	{ requiredKeys: ["curve", "zero"] },
);

/** One way of drawing a kind over time. */
export type Chart = (table: TimeTable, options: Header & Look, env: Env) => Scene;

/** The look as an area chart takes it: no wash, and no zero (its bands stand on zero). */
export const areaLook = ({ wash: _wash, zero: _zero, ...rest }: Header & Look) => rest;

/** The look as a column chart takes it: an area's, and no curve. */
export function columnLook(options: Header & Look) {
	const { curve: _curve, ...rest } = areaLook(options);
	return rest;
}

/**
 * The table with its first series in the palette slot given: a host may send one that is not a
 * finite number, which paints as the first place.
 */
const slotted = (table: TimeTable, slot: number | undefined): TimeTable => ({
	...table,
	series: table.series.map((s, i) => (i === 0 && slot !== undefined ? { ...s, slot } : s)),
});

/**
 * A bucket where the one value is the smallest float beside a zero and a gap: as a share it is
 * all of its bucket, and the gap is the one value missing.
 */
const ALONE_TINY = {
	table: {
		x: timeBuckets("2025-04-09", { grain: "day", count: 2 }),
		series: [
			{ key: "s0", label: "", slot: 0, values: [0, Number.MIN_VALUE], measure: measure("Value") },
			{ key: "s1", label: "", slot: 0, values: [0, null], measure: measure("Value") },
		],
	},
	env: { width: 120, height: 80, measure: tableMeasure, locale: "en-US" },
	header: {},
	look: { curve: "straight" as const, zero: false },
};

/** Any series over time, in any room, under any header, asked to look any way. */
export const charts = fc
	.record({
		table: tables,
		env: envs,
		header: headers,
		look: looks,
		slot: fc.option(anySlots, { nil: undefined }),
	})
	.map(({ table, slot, ...rest }) => ({ ...rest, table: slotted(table, slot) }));

/**
 * How many of a series' values are missing, bucket by bucket: every one, before its first value,
 * between and after its last; none for a series with no value at all, which is counted as a
 * series with none.
 */
export function unvaluedIn(values: readonly (number | null)[], buckets: number): number {
	const kept = Array.from({ length: buckets }, (_b, i) => settled(values[i] ?? null));
	const missing = kept.filter((v) => v === null).length;
	return missing === buckets ? 0 : missing;
}

/** What had no value in the data: the series with none, and every value missing from a series that has some. */
export const missingIn = (table: TimeTable) => ({
	series: table.series.filter((s) => s.values.every((v) => settled(v) === null)).length,
	values: table.series.reduce((sum, s) => sum + unvaluedIn(s.values, table.x.buckets.length), 0),
});

/** Whether a table has a value to draw: some series has one that is finite. */
export const anyValue = (table: TimeTable) =>
	table.series.some((s) => s.values.some((v) => settled(v) !== null));

/** What a summary says had no value: none of either when it says nothing. */
export const missingSaid = (summary: string) => ({
	series: noValueSaid(summary, "series", "series"),
	values: noValueSaid(summary, "value"),
});

/**
 * The laws of any chart, over each way of drawing a kind: for any series, any number of
 * buckets, some skipped, a period still running or not. `reads` is the table a way of drawing
 * shows when it is not the one given: a chart of shares shows each value's share, and so says
 * what had no share. `focus` is the key of the one series a way of drawing keeps in colour, the
 * rest grey context.
 */
export function timeLaws(
	kinds: Readonly<Record<string, Chart>>,
	how: { reads?: (table: TimeTable) => TimeTable; focus?: string } = {},
): void {
	const reads = how.reads ?? ((table: TimeTable) => table);
	const painted = (table: TimeTable) => paintedSeries(reads(table), how.focus);
	describe.each(Object.entries(kinds))("a %s chart", (_name, chart) => {
		sceneLaws(
			charts.map(
				({ table, env, header, look }): Drawn => ({
					env,
					draw: () => chart(table, { ...header, ...look }, env),
					settled: () => chart(settledTable(table), { ...header, ...look }, env),
					some: anyValue(reads(table)),
				}),
			),
		);

		it("takes an empty title as no title: names its bucket as a bucket with none, in its tooltip and its summary", () => {
			fc.assert(
				fc.property(charts, ({ table, env, header, look }) => {
					const called = emptyTitles((given) => chart(given, { ...header, ...look }, env), table);
					expect(called.drawn).toEqual(called.owed);
				}),
			);
		});

		it("draws each series in the colour the palette rule owes it: its own, Other's grey when it brings none, else its slot's place", () => {
			fc.assert(
				fc.property(charts, ({ table, env, header, look }) => {
					const scene = chart(table, { ...header, ...look }, env);
					expect(paintsOff(scene, painted(table))).toEqual([]);
				}),
			);
		});

		it("gives a table of its stops a column for every series, one with no value too", () => {
			fc.assert(
				fc.property(charts, ({ table, env, header, look }) => {
					expect(columnsOff(chart(table, { ...header, ...look }, env), reads(table))).toEqual([]);
				}),
			);
		});

		it("says what had no value: each series with none, and every value missing from a series that has some", () => {
			fc.assert(
				fc.property(charts, ({ table, env, header, look }) => {
					const scene = chart(table, { ...header, ...look }, env);
					expect(missingSaid(scene.summary)).toEqual(missingIn(reads(table)));
				}),
				{ examples: [[ALONE_TINY]] },
			);
		});
	});
}

/**
 * The laws of names, for a way of drawing several series: never several colours with no names,
 * and no name in a legend wider than the legend's cap.
 */
export function nameLaws(chart: Chart): void {
	it("never writes a name in its legend wider than the legend's cap", () => {
		fc.assert(
			fc.property(charts, ({ table, env, header, look }) => {
				const scene = chart(table, { ...header, ...look, naming: "legend" }, env);
				expect(wideLegendNames(scene, env.measure)).toEqual([]);
			}),
		);
	});

	it("draws several series in their colours only beside names for them, unless told to name none", () => {
		fc.assert(
			fc.property(charts, ({ table, env, header, look: { naming: _naming, ...look } }) => {
				const legend = { naming: "legend" as const };
				expect(unnamedColours(chart(table, { ...header, ...look, ...legend }, env))).toBe(false);
				expect(unnamedColours(chart(table, { ...header, ...look }, env))).toBe(false);
			}),
		);
	});
}
