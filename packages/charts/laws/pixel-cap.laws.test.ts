import { describe, expect, it } from "vitest";
import {
	areaChart,
	columnChart,
	lineChart,
	measure,
	multiplesChart,
	type Scene,
	statChart,
	type TimeTable,
	tableMeasure,
	timeBuckets,
} from "../src/index";
import { flat } from "./scene";

// Law: every chart over time draws no more than its pixels can show, and still reaches every
// bucket. However many buckets it is given, it draws a few marks a pixel column a series: lines,
// bands, panels and a stat's course keep, in each pixel column, only the points that change
// what is seen there (`marks/thin.ts`), and columns share a column among the buckets of one
// (`kinds/columns-data.ts`). What a pointer, a key and the table reach is not thinned: a stop
// for every bucket, each written only when read (`scene/lazy.ts`).

const visits = measure("Visits");
const env = { width: 640, height: 320, measure: tableMeasure };

/** Six series of `count` days, a seeded walk each. */
function days(count: number): TimeTable {
	let seed = 7;
	const next = () => {
		seed = (seed * 48_271) % 2_147_483_647;
		return seed / 2_147_483_647;
	};
	return {
		x: timeBuckets("2020-01-01", { grain: "day", count }),
		series: Array.from({ length: SERIES }, (_s, s) => {
			let v = 100 + s * 20;
			return {
				key: `s${String(s)}`,
				label: `Series ${String(s + 1)}`,
				measure: visits,
				values: Array.from({ length: count }, () => {
					v = Math.max(0, v + (next() - 0.5) * 10);
					return Math.round(v);
				}),
			};
		}),
	};
}

const KINDS: Record<string, (table: TimeTable) => Scene> = {
	line: (t) => lineChart(t, {}, env),
	area: (t) => areaChart(t, {}, env),
	column: (t) => columnChart(t, {}, env),
	multiples: (t) => multiplesChart(t, {}, env),
	stat: (t) =>
		statChart(
			{ x: t.x, series: t.series.slice(0, 1) },
			{ title: "Visits", measure: visits, value: 1 },
			env,
		),
};

const BUCKETS = 48_000;
const SERIES = 6;

/**
 * How many marks a scene draws: each path's points (every number pair it moves or lines to) and
 * each other mark one. A picture thinned to its pixels holds a few a pixel column a series.
 */
const marksIn = (scene: Scene) =>
	flat(scene.nodes).reduce(
		(n, node) => n + (node.kind === "path" ? (node.d.match(/[ML]/gu) ?? []).length : 1),
		0,
	);

/** The most marks a picture of this width shows: twelve a pixel column a series (a band keeps the first, last, least and most of each of its two edges, and the line along it), and its words. */
const MOST = 12 * env.width * SERIES + 400;

describe("law: a chart over time draws no more than its pixels show", () => {
	it.each(Object.entries(KINDS))(
		"%s: of 48,000 buckets draws a few marks a pixel, and keeps a stop for every bucket",
		(_k, draw) => {
			const scene = draw(days(BUCKETS));
			expect(marksIn(scene)).toBeLessThanOrEqual(MOST);
			// Every bucket keeps its stop: a pointer, a key and the table reach each one.
			const buckets = new Set((scene.hover?.stops ?? []).map((stop) => stop.key)).size;
			expect(buckets).toBeGreaterThanOrEqual(BUCKETS);
		},
	);
});
