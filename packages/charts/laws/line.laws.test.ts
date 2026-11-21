import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	areaChart,
	type Curve,
	columnChart,
	lineChart,
	measure as measureOf,
	renderSvg,
	type Scene,
	type TextMeasurer,
	type TimeTable,
	tableMeasure,
	timeBuckets,
} from "../src/index";
import { headers, numbers, roomyEnvs, settled } from "./arbitraries";
import { linesOffData } from "./drawn";
import { revenue } from "./every-kind-cases";
import { type Bounds, flat, of, stopsOf, textBoxes } from "./scene";
import { runsOf } from "./scene-data";
import { across } from "./scene-reads";
import { charts, NOTES, nameLaws, timeLaws } from "./time";

/**
 * A line chart keeps every law of a chart, drawn plain, with notes, or with one series in
 * focus; it draws each value at its height on one scale, on its series' line, the numbers on its
 * axis where that scale puts them; its summary names every measure of its series; and it never
 * draws a line across data that is not there: a bucket the data skips, or a value a series
 * does not have.
 */
timeLaws({
	line: (table, options, env) => lineChart(table, options, env),
	"line with notes": (table, options, env) => lineChart(table, { ...options, ...NOTES }, env),
});

timeLaws(
	{
		"line in focus": (table, options, env) => lineChart(table, { ...options, focus: ["s0"] }, env),
	},
	{ focus: "s0" },
);

type Gap = { from: number; to: number };

/** The x of each stop either side of every place where the data skips a bucket. */
function skips(table: TimeTable, scene: Scene): Gap[] {
	const stops = stopsOf(scene);
	return table.x.buckets.flatMap((bucket, i) => {
		const next = table.x.buckets[i + 1];
		const [from, to] = [stops[i], stops[i + 1]];
		if (next === undefined || from === undefined || to === undefined) return [];
		return bucket.to < next.from ? [{ from: from.x, to: to.x }] : [];
	});
}

/** The x of each stop where some values have none. */
function holes(values: readonly (number | null)[] | undefined, scene: Scene): Gap[] {
	return stopsOf(scene).flatMap((stop, i) =>
		values !== undefined && settled(values[i] ?? null) === null
			? [{ from: stop.x, to: stop.x }]
			: [],
	);
}

/** The paths of some parts in one series' group. */
const pathsIn = (nodes: Parameters<typeof flat>[0], parts: readonly string[]) =>
	flat(nodes).flatMap((n) => (n.kind === "path" && parts.includes(n.part ?? "") ? [n.d] : []));

/**
 * Every run of a line, its wash or the period before it that reaches across data that is not
 * there: a bucket skipped, for any of them; a value its own series (or its period before) has not.
 */
function crossings(table: TimeTable, scene: Scene): Gap[] {
	const all = pathsIn(scene.nodes, ["line", "before", "wash"]);
	const own = of(scene, "series", "group").flatMap((group) => {
		const series = table.series.find((s) => s.key === group.key);
		return [
			...across(pathsIn(group.children, ["line", "wash"]), holes(series?.values, scene)),
			...across(pathsIn(group.children, ["before"]), holes(series?.previous, scene)),
		];
	});
	return [...across(all, skips(table, scene)), ...own];
}

describe("a line chart", () => {
	it("never draws a line or its wash across a bucket the data skips or a value it does not have", () => {
		fc.assert(
			fc.property(charts, ({ table, env, header, look }) => {
				const scene = lineChart(table, { ...header, ...look }, env);
				expect(crossings(table, scene)).toEqual([]);
			}),
		);
	});

	it("draws each value and each value of the period before at its height on one scale, on its series' line and the line between its values, from zero or not, each number on its axis where that scale puts it", () => {
		fc.assert(
			fc.property(charts, ({ table, env, header, look }) => {
				const fromZero = lineChart(table, { ...header, ...look, zero: true }, env);
				const own = lineChart(table, { ...header, ...look, zero: false }, env);
				expect(linesOffData(fromZero, table, look.curve)).toEqual([]);
				expect(linesOffData(own, table, look.curve)).toEqual([]);
			}),
		);
	});
});

describe("a line chart of several series", () => {
	nameLaws((table, options, env) => lineChart(table, options, env));

	it("names every measure of its series in its summary's first sentence, and no other", () => {
		fc.assert(
			fc.property(measured, ({ table, env, header, look }) => {
				const [opening = ""] = lineChart(table, { ...header, ...look }, env).summary.split(". ");
				const given = new Set(table.series.map((s) => s.measure.label));
				expect(MEASURES.filter((label) => opening.includes(label))).toEqual(
					MEASURES.filter((label) => given.has(label)),
				);
			}),
		);
	});
});

/** The names a series' measure may have: a chart may show several kinds of number. */
const MEASURES = ["Tasks", "Hours", "Seats"];

/** Charts whose series are each in one of the measures, picked series by series. */
const measured = fc
	.record({ chart: charts, picks: fc.array(fc.nat(2), { minLength: 7, maxLength: 7 }) })
	.map(({ chart, picks }) => ({
		...chart,
		table: {
			...chart.table,
			series: chart.table.series.map((s, i) => ({
				...s,
				measure: { ...s.measure, label: MEASURES[picks[i] ?? 0] ?? "" },
			})),
		},
	}));

/**
 * One series over some days, in dollars, named at its end, in a picture with room for it. Its
 * last days may have no value: the line then stops before the plot's edge.
 */
const oneSeries = fc
	.record({
		values: fc.array(numbers, { minLength: 1, maxLength: 12 }),
		after: fc.nat(3),
		env: roomyEnvs,
		header: headers,
		curve: fc.constantFrom<Curve>("straight", "smooth", "step"),
	})
	.map(({ values, after, env, header, curve }) => ({
		table: {
			x: timeBuckets("2025-03-09", { grain: "day", count: values.length + after }),
			series: [
				{
					key: "s0",
					label: "Pro",
					slot: 0,
					values: [...values, ...Array.from({ length: after }, () => null)],
					measure: revenue,
				},
			],
		},
		// The line ends short of the edge: it has one day, or days with no value after its last.
		short: after > 0 || values.length === 1,
		env,
		options: { ...header, curve, naming: "end" as const },
	}));

describe("a line chart named at its end", () => {
	it("ties the label of a line that ends short of the plot's edge to its last point with a leader; a line to the edge needs none", () => {
		fc.assert(
			fc.property(oneSeries, ({ table, short, env, options }) => {
				const scene = lineChart(table, options, env);
				expect(leadersOff(scene, env.measure, short)).toEqual([]);
			}),
		);
	});
});

type At = { x: number; y: number };

/**
 * Every way a scene's leaders break "the label of a line that ends short of the plot's edge
 * (`short`: one point, or no value in its last periods) has one leader, from just past its last
 * point to just short of the label, at their heights; a line that reaches the plot's edge, or
 * a label not drawn, has none".
 */
function leadersOff(scene: Scene, measure: TextMeasurer, short: boolean): string[] {
	const leaders = of(scene, "leader", "path").flatMap((path) => runsOf(path.d));
	const label = textBoxes(scene, measure).find((text) => text.part === "end-label");
	// With no label (no room for one), or a line to the edge, there is nothing to tie.
	if (!short || label === undefined)
		return leaders.length === 0 ? [] : [`${String(leaders.length)} leaders`];
	const point = stopsOf(scene)
		.flatMap((stop) => stop.items)
		.at(-1);
	const [from, to] = leaders.length === 1 ? (leaders[0]?.vertices ?? []) : [];
	if (point === undefined || from === undefined || to === undefined)
		return [`${String(leaders.length)} leaders for a line that ends short`];
	return tiedOff({ from, to }, point, label.box);
}

/** Whether a number is past another by no more than a leader keeps clear. */
const near = (a: number, b: number) => a >= b && a - b <= LEAD_GAP;

/** How a leader misses: not starting just past its point at its height, or not ending just short of its label, within its height. */
function tiedOff(leader: { from: At; to: At }, point: At, label: Bounds): string[] {
	const { from, to } = leader;
	const fromPoint = near(from.x, point.x) && Math.abs(from.y - point.y) < 0.5;
	const toLabel = near(label.left, to.x) && to.y >= label.top && to.y <= label.bottom;
	return [...(fromPoint ? [] : ["not from its point"]), ...(toLabel ? [] : ["not to its label"])];
}

/** How far a leader may stop short of its point and its label: clear of the dot, clear of the words. */
const LEAD_GAP = 10;

describe("a chart over time given a series in a second unit", () => {
	const x = timeBuckets("2026-01-01", { grain: "month", count: 4 });
	const visits = {
		key: "v",
		label: "Visits",
		measure: measureOf("Visits"),
		values: [4, 9, 12, 15],
	};
	const dollars = measureOf("Revenue", { currency: "USD" });
	const revenues = { key: "r", label: "Revenue", measure: dollars, values: [10, 14, 13, 16] };
	const table = { x, series: [visits, revenues] };
	const env = { width: 480, height: 240, measure: tableMeasure };

	it.each([
		["line", () => lineChart(table, {}, env)],
		["column", () => columnChart(table, {}, env)],
		["area", () => areaChart(table, {}, env)],
	])("as a %s chart draws the first unit alone and names the other under the plot", (_k, draw) => {
		const scene = draw();
		expect(scene.left).toEqual([{ key: "r", label: "Revenue" }]);
		const named = flat(scene.nodes).flatMap((n) =>
			n.kind === "text" && n.part === "more" ? [n] : [],
		);
		expect(named.map((n) => n.text).join(" ")).toContain("Revenue");
		expect(named.every((n) => n.y > scene.plot.y + scene.plot.height)).toBe(true);
		expect(scene.summary).toContain("Revenue in another unit");
		expect(renderSvg(scene)).toContain("Revenue");
	});

	it("draws two plain measures on one axis, as before", () => {
		const hours = { ...revenues, measure: measureOf("Hours") };
		expect(lineChart({ x, series: [visits, hours] }, {}, env).left).toBeUndefined();
	});
});

/**
 * Law: a name at a series' end is whole. Names that would not fit whole in the room beside the
 * plot go to a legend, where each is written in full: a cut name ("90th percen…") reads as
 * another series, and the room taken for it starves the plot.
 */
describe("a chart over time that names its series at their ends", () => {
	it.each([
		["line", lineChart],
		["area", areaChart],
		["column", columnChart],
	] as const)(
		"as a %s chart writes every end name whole, or names its series in a legend",
		(_k, draw) => {
			fc.assert(
				fc.property(charts, ({ table, env, header }) => {
					const scene = draw(table, header, env);
					const cut = of(scene, "end-label", "text").flatMap((t) =>
						t.full === undefined ? [] : [t.full],
					);
					expect(cut).toEqual([]);
				}),
			);
		},
	);

	it("names two series of a half-width tile in a legend when one's name is long", () => {
		const x = timeBuckets("2026-08-24", { grain: "week", count: 12 });
		const one = (key: string, label: string, base: number) => ({
			key,
			label,
			measure: measureOf("Days"),
			values: Array.from({ length: 12 }, (_v, i) => base + (i % 3) + 0.25),
		});
		const table = {
			x,
			series: [one("p50", "Median", 4), one("p90", "Ninetieth percentile of time to close", 11)],
		};
		const scene = lineChart(table, {}, { width: 620, height: 380, measure: tableMeasure });
		expect(of(scene, "end-label", "text").filter((t) => t.full !== undefined)).toEqual([]);
		expect(scene.plot.width).toBeGreaterThan(620 * 0.7);
	});
});
