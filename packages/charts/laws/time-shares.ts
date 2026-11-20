import * as fc from "fast-check";
import { expect, it } from "vitest";
import { measure, type Scene, type TimeTable } from "../src/index";
import { settled } from "./arbitraries";
import { of, stopsOf } from "./scene";
import { type Chart, charts } from "./time";

// What the laws of charts of shares read (columns and areas as shares): the table as such a
// chart shows it, worked out apart from the chart, and the laws every chart of shares keeps.

/** What a share is read as: a percent of its bucket's whole. */
const SHARE = measure("Share", { percent: true });

/**
 * A table as a chart of shares shows it, worked out apart from the chart: each value as its
 * share of its bucket's whole. A bucket has no shares when its whole is not above zero or a
 * part of it is below zero. Values that do not add up are not shares, and are shown as given.
 * A share is read as a percent: that is the measure its axis is written in.
 */
export function asShares(table: TimeTable): TimeTable {
	if (table.series.some((s) => s.measure.additive === false)) return table;
	const at = (values: readonly (number | null)[], i: number) => settled(values[i] ?? null);
	const wholes = table.x.buckets.map((_b, i) => {
		const parts = table.series.map((s) => at(s.values, i) ?? 0);
		return parts.some((part) => part < 0) ? 0 : parts.reduce((sum, part) => sum + part, 0);
	});
	// A part above zero is a share above zero, as a chart draws it: the smallest float over a
	// whole underflows to zero, and a value that is something is never read as nothing.
	const share = (value: number | null, whole: number) => {
		if (value === null || whole <= 0) return null;
		return value > 0 && value / whole === 0 ? Number.MIN_VALUE : value / whole;
	};
	return {
		...table,
		series: table.series.map((s) => ({
			...s,
			measure: SHARE,
			values: wholes.map((whole, i) => share(at(s.values, i), whole)),
		})),
	};
}

/** Where each stack drawn ends: the top of each column, else the top of the bands at each stop. */
function stackTops(scene: Scene): number[] {
	const bars = of(scene, "bar", "rect");
	if (bars.length === 0)
		return stopsOf(scene).flatMap((stop) =>
			stop.items.length === 0 ? [] : [Math.min(...stop.items.map((item) => item.y))],
		);
	const tops = new Map<number, number>();
	for (const bar of bars) {
		const middle = Math.round(bar.x + bar.width / 2);
		tops.set(middle, Math.min(tops.get(middle) ?? bar.y, bar.y));
	}
	return [...tops.values()];
}

/** What keeps a chart of shares from ending at the whole: an axis not up to 100%, a stack short of it. */
function shortOfWhole(scene: Scene): string[] {
	const tops = stackTops(scene);
	const [top] = of(scene, "tick", "text")
		.filter((tick) => tick.baseline === "middle")
		.toSorted((a, b) => a.y - b.y);
	if (tops.length === 0) return [];
	if (top?.text !== "100%") return [`the axis ends at ${top?.text ?? "nothing"}`];
	return tops.flatMap((y) => (Math.abs(y - top.y) <= 0.5 ? [] : [`a stack ends at ${String(y)}`]));
}

/**
 * The table read in a measure that adds up: only such values are stacked, or shown as shares.
 * A measure that adds up is kept (money, whole counts, plain numbers), so stacks are drawn in
 * each; one that does not (a rate) is read as a plain number.
 */
export const adding = (table: TimeTable): TimeTable => ({
	...table,
	series: table.series.map((s) =>
		s.measure.additive === false ? { ...s, measure: measure("Value") } : s,
	),
});

/** The laws of shares, for a way of drawing them: every bucket's stack ends at the whole, and its measure is named a share. */
export function shareLaws(chart: Chart): void {
	it("names its measure as a share of the total", () => {
		fc.assert(
			fc.property(charts, ({ table, env, header, look }) => {
				const given = adding(table);
				const { summary } = chart(given, { ...header, ...look }, env);
				expect(summary).toContain(` of ${labelOf(given)}, share of total`);
			}),
		);
	});

	it("ends every bucket's stack at 100%, on an axis that ends there", () => {
		fc.assert(
			fc.property(charts, ({ table, env, header, look }) => {
				expect(shortOfWhole(chart(adding(table), { ...header, ...look }, env))).toEqual([]);
			}),
		);
	});
}

/** What the table's values are of: its first series' measure's label. */
const labelOf = (table: TimeTable) => table.series[0]?.measure.label ?? "";
