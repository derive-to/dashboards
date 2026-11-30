import { describe, expect, it } from "vitest";
import {
	areaChart,
	barChart,
	calendarChart,
	chordChart,
	columnChart,
	courseChart,
	densityChart,
	dumbbellChart,
	type Env,
	flowChart,
	funnelChart,
	gridChart,
	histogramChart,
	lineChart,
	loomChart,
	measure,
	multiplesChart,
	partsChart,
	renderSvg,
	type Scene,
	scatterChart,
	slopeChart,
	stackChart,
	statChart,
	swarmChart,
	type TimeTable,
	tableMeasure,
	timeBuckets,
	treemapChart,
	waterfallChart,
} from "../src/index";
import { POINTS_PER_COLUMN, SHAPES_PER_COLUMN } from "../src/marks/budget";
import { flat } from "./scene";

// Law: no chart draws more than its pixels can show. However many rows, buckets, series or points
// it is given, every kind draws at most a fixed number of points along its paths and a fixed
// number of shapes a pixel column of its width (`marks/budget.ts`): lines, bands, panels and a
// stat's course are thinned (`marks/thin.ts`), columns hold more buckets as they crowd, a grid
// draws the rows its cells allow, and dots that fall on one spot are drawn as one. What a
// pointer, a key and the table reach is not cut: a stop for every bucket and every point, each
// written only when read (`scene/lazy.ts`). And so the picture's SVG stays small at any size of
// data.

const visits = measure("Visits", { additive: true });
const rate = measure("Rate", { additive: false });

/** A seeded run of numbers in [0, 1), the same on every run. */
function numbers(count: number, seed: number): number[] {
	let s = seed;
	return Array.from({ length: count }, () => {
		s = (s * 48_271) % 2_147_483_647;
		return s / 2_147_483_647;
	});
}

/** Some series of `count` days, a seeded walk each. */
function days(series: number, count: number, of = visits): TimeTable {
	const steps = numbers(series * count, 7);
	return {
		x: timeBuckets("2020-01-01", { grain: "day", count }),
		series: Array.from({ length: series }, (_s, s) => {
			let v = 100 + s * 20;
			return {
				key: `s${String(s)}`,
				label: `Series ${String(s + 1)}`,
				measure: of,
				values: Array.from({ length: count }, (_v, i) => {
					v = Math.max(0, v + ((steps[s * count + i] ?? 0) - 0.5) * 10);
					return Math.round(v);
				}),
			};
		}),
	};
}

/** Rows of things, each with a value. */
const rows = (count: number) =>
	numbers(count, 11).map((v, i) => ({
		key: `r${String(i)}`,
		label: `Thing ${String(i)}`,
		value: Math.round(v * 1000),
	}));

/** Links among some things, each from one to another (or itself) once, a seeded count each. */
const among = (count: number, things: number) =>
	rows(count).map((r, i) => ({
		from: `Thing ${String(i % things)}`,
		to: `Thing ${String(Math.floor(i / things) % things)}`,
		value: r.value,
	}));

type Case = { draw: (env: Env) => Scene; reach?: number };

/** Every kind, each given far more than a picture can show. */
const CASES: Record<string, Case> = {
	"line, 50 series of 10,000 days": {
		draw: (e) => lineChart(days(50, 10_000), {}, e),
		reach: 10_000,
	},
	"line, 6 series of 48,000 days": {
		draw: (e) => lineChart(days(6, 48_000), {}, e),
		reach: 48_000,
	},
	"area, 50 series of 10,000 days": {
		draw: (e) => areaChart(days(50, 10_000), {}, e),
		reach: 10_000,
	},
	"area as shares, 50 series": {
		draw: (e) => areaChart(days(50, 10_000), { arrange: "share" }, e),
		reach: 10_000,
	},
	"area of rates (lines), 50 series": {
		draw: (e) => areaChart(days(50, 10_000, rate), {}, e),
		reach: 10_000,
	},
	"columns, 50 series of 10,000 days": {
		draw: (e) => columnChart(days(50, 10_000), {}, e),
		reach: 10_000,
	},
	"columns side by side, 50 series": {
		draw: (e) => columnChart(days(50, 10_000), { arrange: "grouped" }, e),
		reach: 10_000,
	},
	"multiples, 50 series of 10,000 days": {
		draw: (e) => multiplesChart(days(50, 10_000), {}, e),
	},
	"stat, 48,000 days": {
		draw: (e) =>
			statChart({ ...days(1, 48_000) }, { title: "Visits", measure: visits, value: 1 }, e),
	},
	"course of columns, 48,000 days": {
		draw: (e) => courseChart(days(1, 48_000), {}, e),
		reach: 48_000,
	},
	"course of a line, 48,000 days": {
		draw: (e) => courseChart(days(1, 48_000, rate), {}, e),
		reach: 48_000,
	},
	"scatter, 20,000 points in 5 groups": {
		draw: (e) => {
			const xy = numbers(40_000, 5);
			const points = Array.from({ length: 20_000 }, (_p, i) => ({
				key: `p${String(i)}`,
				label: `Point ${String(i)}`,
				x: (xy[2 * i] ?? 0) * 1000,
				y: (xy[2 * i + 1] ?? 0) * 1000,
				group: `g${String(i % 5)}`,
			}));
			return scatterChart(points, { x: visits, y: visits }, e);
		},
		reach: 20_000,
	},
	"grid, 200 by 500": {
		draw: (e) => {
			const all = numbers(100_000, 5);
			return gridChart(
				{
					rows: Array.from({ length: 200 }, (_r, r) => ({
						key: `r${String(r)}`,
						label: `Row ${String(r)}`,
					})),
					columns: Array.from({ length: 500 }, (_c, c) => ({
						key: `c${String(c)}`,
						label: `C${String(c)}`,
					})),
					values: Array.from({ length: 200 }, (_r, r) =>
						all.slice(r * 500, (r + 1) * 500).map((v) => Math.round(v * 1000)),
					),
				},
				{ measure: visits },
				e,
			);
		},
	},
	"histogram, 200,000 values": {
		draw: (e) =>
			histogramChart(
				numbers(200_000, 9).map((v) => v * 1000),
				{ measure: visits, highlight: [100, 200] },
				e,
			),
	},
	"bars, 2,000 rows": { draw: (e) => barChart(rows(2000), { measure: visits }, e) },
	"dumbbell, 2,000 rows": {
		draw: (e) =>
			dumbbellChart(
				rows(2000).map((r, i) => ({ ...r, from: r.value, to: r.value + (i % 13) })),
				{ measure: visits, fromLabel: "Then", toLabel: "Now" },
				e,
			),
	},
	"slope, 2,000 rows": {
		draw: (e) =>
			slopeChart(
				rows(2000).map((r, i) => ({ ...r, from: r.value, to: r.value + (i % 13) })),
				{ measure: visits, fromLabel: "Then", toLabel: "Now" },
				e,
			),
	},
	"funnel, 2,000 steps": {
		draw: (e) =>
			funnelChart(
				rows(2000).map((r, i) => ({ ...r, value: 100_000 - i })),
				{ measure: visits },
				e,
			),
	},
	"waterfall, 2,000 steps": {
		draw: (e) => waterfallChart(rows(2000), { measure: visits }, e),
	},
	"stack, 2,000 rows by 12 parts": {
		draw: (e) => {
			const all = numbers(24_000, 17);
			return stackChart(
				{
					rows: rows(2000).map(({ key, label }) => ({ key, label })),
					parts: Array.from({ length: 12 }, (_p, p) => ({
						key: `p${String(p)}`,
						label: `Part ${String(p)}`,
					})),
					values: Array.from({ length: 2000 }, (_r, r) =>
						all.slice(r * 12, (r + 1) * 12).map((v) => Math.round(v * 1000)),
					),
				},
				{ measure: visits },
				e,
			);
		},
	},
	"swarm, 20,000 points in 5 groups": {
		draw: (e) =>
			swarmChart(
				numbers(20_000, 13).map((v, i) => ({
					key: `p${String(i)}`,
					label: `Point ${String(i)}`,
					value: Math.round(v * 1000),
					group: `g${String(i % 5)}`,
				})),
				{ measure: visits },
				e,
			),
	},
	"density, 200,000 points in 3 groups": {
		draw: (e) =>
			densityChart(
				numbers(200_000, 19).map((v, i) => ({
					label: `Point ${String(i)}`,
					value: Math.round(v * 1000),
					group: `g${String(i % 3)}`,
				})),
				{ measure: visits },
				e,
			),
	},
	// A calendar of more days than its picture has room for draws none of them.
	"calendar, 48,000 days": { draw: (e) => calendarChart(days(1, 48_000), {}, e) },
	"calendar, two years of days": {
		draw: (e) => calendarChart(days(1, 730), {}, e),
		reach: 730,
	},
	"treemap, 2,000 parts": { draw: (e) => treemapChart(rows(2000), { measure: visits }, e) },
	"parts, 2,000 parts": { draw: (e) => partsChart(rows(2000), { measure: visits }, e) },
	"flow, 2,000 links over three stages": {
		draw: (e) =>
			flowChart(
				{
					links: rows(2000).map((r, i) => ({
						from: i < 1000 ? "start" : `Thing ${String(i - 1000)}`,
						to: r.label,
						value: r.value,
					})),
				},
				{ measure: visits },
				e,
			),
	},
	"chord, 2,000 links among 45 things": {
		draw: (e) => chordChart({ links: among(2000, 45) }, { measure: visits }, e),
	},
	"loom, 2,000 links among 45 things": {
		draw: (e) => loomChart({ links: among(2000, 45) }, { measure: visits }, e),
	},
};

/**
 * What a scene draws: its paths' points (every point a path moves, lines or curves to), its
 * other shapes, and its words.
 */
function marksIn(scene: Scene): { points: number; shapes: number; words: number } {
	const count = { points: 0, shapes: 0, words: 0 };
	for (const node of flat(scene.nodes)) {
		if (node.kind === "text") count.words += 1;
		else if (node.kind === "path") count.points += (node.d.match(/[MLC]/gu) ?? []).length;
		else count.shapes += 1;
	}
	return count;
}

/** The most bytes of SVG a pixel column: its points' numbers, and its shapes' attributes (an outlined, dashed bar the most). */
const BYTES_PER_COLUMN = 16 * POINTS_PER_COLUMN + 200 * SHAPES_PER_COLUMN;

/** The most words a picture writes, whatever its data: its header, axes, names and notes. */
const WORDS = 400;

const WIDTHS = [320, 1280];

describe("law: no chart draws more than its pixels can show", () => {
	it.each(Object.entries(CASES))("%s", (_name, { draw, reach }) => {
		for (const width of WIDTHS) {
			const scene = draw({ width, height: 320, measure: tableMeasure });
			const { points, shapes, words } = marksIn(scene);
			expect(points).toBeLessThanOrEqual(POINTS_PER_COLUMN * width);
			expect(shapes).toBeLessThanOrEqual(SHAPES_PER_COLUMN * width);
			expect(words).toBeLessThanOrEqual(WORDS);
			// The picture stays small at any size of data, and a path's numbers are written to the
			// tenth of a pixel a picture can show, no finer.
			const svg = renderSvg(scene);
			expect(svg.length).toBeLessThanOrEqual(BYTES_PER_COLUMN * width);
			expect(svg.match(/ d="[^"]*\.\d\d/u)?.[0]).toBeUndefined();
			if (reach === undefined) continue;
			// Every bucket and every point keeps its stop: a pointer, a key and the table reach each one.
			expect(scene.hover?.stops.length ?? 0).toBeGreaterThanOrEqual(reach);
		}
	});
});
