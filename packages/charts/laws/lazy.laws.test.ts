import { describe, expect, it } from "vitest";
import {
	areaChart,
	columnChart,
	courseChart,
	type GridData,
	gridChart,
	lineChart,
	type Measure,
	measure,
	multiplesChart,
	type Scene,
	type TimeTable,
	tableMeasure,
	timeBuckets,
} from "../src/index";

// Law: building a chart writes no value a pointer has not reached. Drawing a picture of N
// buckets writes as many values as it draws words for (ticks, ends, the summary), not N: a
// stop's values are written the first time the stop is read. Reading every stop then writes
// each value once, so the table a screen reader is given is still whole.

/** A measure that counts how many values it has written. */
function counting(): { measure: Measure; written: () => number } {
	const own = measure("Visits");
	let written = 0;
	const text = (value: number) => {
		written += 1;
		return own.text(value);
	};
	return { measure: { ...own, text }, written: () => written };
}

/** Series of `count` days each, every value there. */
function days(series: number, count: number, of: Measure): TimeTable {
	return {
		x: timeBuckets("2024-01-01", { grain: "day", count }),
		series: Array.from({ length: series }, (_s, s) => ({
			key: `s${s}`,
			label: `Series ${s}`,
			measure: of,
			values: Array.from({ length: count }, (_v, i) => 100 + ((i * 7 + s * 13) % 50)),
		})),
	};
}

const env = { width: 640, height: 320, measure: tableMeasure };
const KINDS: Record<string, (table: TimeTable) => Scene> = {
	line: (t) => lineChart(t, {}, env),
	column: (t) => columnChart(t, {}, env),
	area: (t) => areaChart(t, {}, env),
	multiples: (t) => multiplesChart(t, {}, env),
	"course of columns": (t) => courseChart(t, { shape: "columns" }, env),
	"course of a line": (t) => courseChart(t, { shape: "line" }, env),
};

/** Values written to build a chart of so many buckets, and then to read every one of its stops. */
function writes(draw: (table: TimeTable) => Scene, count: number) {
	const { measure: of, written } = counting();
	const scene = draw(days(3, count, of));
	const built = written();
	const items = (scene.hover?.stops ?? []).reduce((n, stop) => n + stop.items.length, 0);
	return { built, read: written() - built, items };
}

describe("law: building a chart over time writes no stop's value", () => {
	it.each(Object.entries(KINDS))("%s: ten times the buckets writes no more to draw", (_k, draw) => {
		const small = writes(draw, 400);
		const large = writes(draw, 4000);
		expect(large.built).toBeLessThanOrEqual(small.built + 3);
		// Every stop, once read, has a value for each series at each bucket it stands for.
		expect(large.read).toBeGreaterThanOrEqual(large.items);
	});
});

describe("law: building a heatmap writes no cell's value", () => {
	it("a grid ten times the size writes no more to draw", () => {
		const grid = (rows: number): GridData => ({
			rows: Array.from({ length: rows }, (_r, r) => ({ key: `r${r}`, label: `Row ${r}` })),
			columns: Array.from({ length: 40 }, (_c, c) => ({ key: `c${c}`, label: `C${c}` })),
			values: Array.from({ length: rows }, (_r, r) =>
				Array.from({ length: 40 }, (_c, c) => (r * 40 + c) % 97),
			),
		});
		const built = (rows: number) => {
			const { measure: of, written } = counting();
			gridChart(grid(rows), { measure: of }, { width: 640, height: 2000, measure: tableMeasure });
			return written();
		};
		expect(built(400)).toBeLessThanOrEqual(built(40) + 3);
	});
});
