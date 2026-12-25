import { describe, expect, it } from "vitest";
import {
	BAD,
	type BarOptions,
	barChart,
	type ChartInputError,
	GOOD,
	MUTED,
	measure,
	ROW_SIZES,
	type Scene,
} from "../src/index";
import { count, env, first, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule the three options of ranked bars keep that a law over all data cannot
// say: what a goal's band, a limit's tick and a written gap look like on a few rows; where a name
// inside its bar and its number are set; what a level's line, its name and its axis read; the
// words each option adds; and every refusal.

// Vitest types its asymmetric matcher as any; toThrow reads the exception name and field.
const invalid = (field: string): Pick<ChartInputError, "field" | "name"> =>
	expect.objectContaining({ name: "ChartInputError", field }) as Pick<
		ChartInputError,
		"field" | "name"
	>;

const sales = measure("Sales", { currency: "USD", better: "up" });
const spend = measure("Spend", { currency: "USD", better: "down" });
const plain = measure("Sales", { currency: "USD" });
const churn = measure("Churn", { percent: true, better: "down" });
/** A host's way of writing points: whole ones. */
const points = (size: number) => `${String(Math.round(size * 100))} pts`;

/** Three rows with a goal (one past it, one on it, one short) and a row with none. */
const QUOTA = [
	{ label: "Ada", value: 118, against: 100 },
	{ label: "Sam", value: 100, against: 100 },
	{ label: "Lin", value: 69, against: 100 },
	{ label: "Kit", value: 50 },
];

/** The colour the gap after each row's value is written in; none for a row with no gap. */
const gapFills = (scene: Scene) =>
	of(scene, "value", "text").map((text) => text.runs?.at(-1)?.fill);

describe("a goal for each row", () => {
	const scene = barChart(QUOTA, { measure: sales, goal: true, againstLabel: "Quota" }, env);

	it("draws a pale band of the bar's own colour from zero to the goal, under a thinner bar", () => {
		const bands = of(scene, "band", "rect");
		const bars = of(scene, "bar", "rect");
		expect(bands.map((band) => band.key)).toEqual(["Ada", "Sam", "Lin"]);
		const band = first(bands);
		const bar = first(bars);
		expect(band.fill).toBe(bar.fill);
		expect(band.opacity).toBeLessThan(0.5);
		expect(bar.opacity).toBeUndefined();
		expect(band.x).toBe(bar.x);
		// Ada is past her goal: her bar runs on beyond the band.
		expect(bar.width).toBeGreaterThan(band.width);
		expect(Math.round(band.height * 0.6)).toBe(bar.height);
		expect(band.y + band.height / 2).toBe(bar.y + bar.height / 2);
	});

	it("still marks each goal with the tick the bars have, ring and line", () => {
		expect(count(scene, "against")).toBe(6);
	});

	it("writes the gap after the value with its arrow, and nothing after a row with no goal", () => {
		expect(texts(scene, "value")).toEqual(["$118 ↑ 18%", "$100 0%", "$69 ↓ 31%", "$50"]);
		expect(gapFills(scene)).toEqual([GOOD, MUTED, BAD, undefined]);
	});

	it.each([
		["a measure that says no way is better leaves every gap grey", plain, [MUTED, MUTED, MUTED]],
		["a limit to stay under reads a gap past it as worse", spend, [BAD, MUTED, GOOD]],
	])("judges the gap by the measure: %s", (_name, reads, fills) => {
		const drawn = barChart(QUOTA, { measure: reads, goal: true }, env);
		expect(gapFills(drawn).slice(0, 3)).toEqual(fills);
	});

	it("says the gap of a row out of focus in grey: context is not judged", () => {
		const drawn = barChart(QUOTA, { measure: sales, goal: true, focus: ["Lin"] }, env);
		expect(gapFills(drawn)).toEqual([MUTED, MUTED, BAD, undefined]);
	});

	it("draws no band for a limit to stay under, only the ticks", () => {
		const limit = barChart(QUOTA, { measure: spend, goal: true, againstLabel: "Budget" }, env);
		expect(count(limit, "band")).toBe(0);
		expect(count(limit, "against")).toBe(6);
		// With no band to sit on, a bar keeps the thickness it has without a goal.
		const without = barChart(QUOTA, { measure: spend }, env);
		expect(first(of(limit, "bar", "rect")).height).toBe(first(of(without, "bar", "rect")).height);
	});

	it.each([
		["a band", sales, "Quota", "The band behind each bar: Quota"],
		["a limit's tick", spend, "Budget", "The line on each bar: Budget"],
	])("names %s under the chart", (_name, reads, againstLabel, footnote) => {
		const drawn = barChart(QUOTA, { measure: reads, goal: true, againstLabel }, env);
		expect(drawn.footnote).toBe(footnote);
	});

	it.each([
		[
			"a goal: how many reached it, the furthest past and the furthest short",
			{ measure: sales, againstLabel: "Quota" },
			"Bar chart of Sales, 4 rows. 2 of 3 reached Quota. Furthest past: Ada, +18%. Furthest short: Lin, −31%.",
		],
		[
			"a limit: how many are within it, and the furthest over",
			{ measure: spend, againstLabel: "Budget" },
			"Bar chart of Spend, 4 rows. 2 of 3 are within Budget. Furthest over: Ada, +18%.",
		],
		[
			"a goal with no name",
			{ measure: sales },
			"Bar chart of Sales, 4 rows. 2 of 3 reached their goal. Furthest past: Ada, +18%. Furthest short: Lin, −31%.",
		],
	])("says of %s", (_name, options, summary) => {
		expect(barChart(QUOTA, { ...options, goal: true }, env).summary).toBe(summary);
	});

	it("says in a row's tooltip how much of its goal it is", () => {
		const asides = stopsOf(scene).map((stop) => stop.items[0]?.aside);
		expect(asides).toEqual([
			"118% of Quota $100",
			"100% of Quota $100",
			"69% of Quota $100",
			undefined,
		]);
	});

	it.each([
		["a goal at zero: the plain difference", { measure: plain }, 5, 0, "$5 ↑ $5"],
		["a share, told how: in points", { measure: churn, points }, 0.46, 0.4, "46% ↑ 6 pts"],
		["a share with its default points writer", { measure: churn }, 0.46, 0.4, "46% ↑ 6 pts"],
	])("writes the gap of %s", (_name, options, value, against, written) => {
		const rows = [{ label: "A", value, against }];
		expect(texts(barChart(rows, { ...options, goal: true }, env), "value")).toEqual([written]);
	});

	it("draws no band and writes no gap for a row with a goal and no value", () => {
		const rows = [
			{ label: "A", value: 3, against: 4 },
			{ label: "B", value: null, against: 4 },
		];
		const drawn = barChart(rows, { measure: sales, goal: true }, env);
		expect(of(drawn, "band", "rect").map((band) => band.key)).toEqual(["A"]);
		expect(texts(drawn, "value")).toHaveLength(1);
	});

	it("in a box too narrow for the gaps, writes each value alone and judges nothing", () => {
		const narrow = barChart(QUOTA, { measure: sales, goal: true }, sized(150, 200));
		expect(texts(narrow, "value")).toEqual(["$118", "$100", "$69", "$50"]);
		expect(gapFills(narrow)).toEqual([undefined, undefined, undefined, undefined]);
	});
});

/** Six pages by visits, the longest bar first. */
const PAGES = [
	{ label: "/pricing", value: 4812 },
	{ label: "/docs/start", value: 3790 },
	{ label: "/blog/launch", value: 2764 },
	{ label: "/changelog", value: 1802 },
	{ label: "/about", value: 1006 },
	{ label: "/careers", value: 512 },
];
const visits = measure("Visits", { whole: true });
const inside: BarOptions = { measure: visits, names: "inside" };

describe("names inside the bars", () => {
	const scene = barChart(PAGES, inside, env);

	it("has no column of names: each bar starts at the left edge, its name six pixels in", () => {
		expect(of(scene, "bar", "rect").map((bar) => bar.x)).toEqual([0, 0, 0, 0, 0, 0]);
		expect(of(scene, "name", "text").map((name) => name.x)).toEqual([6, 6, 6, 6, 6, 6]);
		expect(texts(scene, "name")).toEqual(PAGES.map((page) => page.label));
	});

	it("draws each bar pale, with a solid rule along its foot in the bar's own colour, as long as the bar", () => {
		const bars = of(scene, "bar", "rect");
		const edges = of(scene, "edge", "rect");
		expect(edges.map((edge) => edge.key)).toEqual(bars.map((bar) => bar.key));
		const bar = first(bars);
		const edge = first(edges);
		expect(bar.opacity).toBeLessThan(0.5);
		expect(edge.opacity).toBeUndefined();
		expect(edge.fill).toBe(bar.fill);
		expect([edge.x, edge.width]).toEqual([bar.x, bar.width]);
		expect(edge.y + edge.height).toBe(bar.y + bar.height);
		expect(edge.height).toBeLessThan(bar.height / 4);
	});

	it("sets the numbers in a column at the right edge, each ending there", () => {
		const numbers = of(scene, "value", "text");
		expect(numbers.map((number) => number.text)).toEqual(PAGES.map((p) => visits.text(p.value)));
		expect(numbers.map((number) => [number.x, number.anchor])).toEqual(
			PAGES.map(() => [env.width, "end"]),
		);
	});

	it("draws its rows at the least height a row has, whatever room it is given, and asks for that", () => {
		const heights = stopsOf(scene).map((stop) => stop.band?.height);
		expect(heights).toEqual(PAGES.map(() => ROW_SIZES.least));
		expect(scene.natural).toBe(PAGES.length * ROW_SIZES.least);
		expect(barChart(PAGES, { measure: visits }, env).natural).toBe(PAGES.length * ROW_SIZES.most);
		expect(barChart(PAGES, inside, { ...env, sizing: true }).natural).toBe(scene.natural);
	});

	it("cuts a name only where it would reach the numbers, and keeps the whole of it", () => {
		const long = "A page whose address is far longer than a narrow tile has any room for";
		const rows = [{ label: long, value: 40 }, ...PAGES.slice(0, 2)];
		const narrow = barChart(rows, inside, sized(220, 160));
		const name = first(of(narrow, "name", "text").filter((text) => text.key === long));
		expect(name.text.endsWith("…")).toBe(true);
		expect(name.full).toBe(long);
	});

	it("lets a short bar's name run on past its end", () => {
		const short = "/a-page-few-visit";
		const drawn = barChart([...PAGES, { label: short, value: 12 }], inside, env);
		const bar = first(of(drawn, "bar", "rect").filter((one) => one.key === short));
		const name = first(of(drawn, "name", "text").filter((text) => text.key === short));
		expect(name.text).toBe(short);
		expect(name.x + env.measure(name.text, name)).toBeGreaterThan(bar.x + bar.width);
	});

	it("strikes through no name: the rule of a bar shorter than its name runs under the letters", () => {
		const short = "/a-page-few-visit";
		const drawn = barChart([...PAGES.slice(0, 3), { label: short, value: 300 }], inside, env);
		const name = first(of(drawn, "name", "text").filter((text) => text.key === short));
		const edge = first(of(drawn, "edge", "rect").filter((rect) => rect.key === short));
		expect(name.x + env.measure(name.text, name)).toBeGreaterThan(edge.x + edge.width);
		// The name is set on its middle line: the rule starts no higher than half the letters' size under it.
		expect(edge.y).toBeGreaterThanOrEqual(name.y + name.size / 2);
		expect(of(drawn, "name", "text").some((text) => text.halo === true)).toBe(false);
	});

	it("still draws the tick a bar is read against, over the bar", () => {
		const rows = PAGES.map((page) => ({ ...page, against: 2000 }));
		expect(count(barChart(rows, inside, env), "against")).toBe(12);
	});

	it("says what the chart with its names beside says: its summary and every tooltip", () => {
		const beside = barChart(PAGES, { measure: visits }, env);
		expect(scene.summary).toBe(beside.summary);
		const said = (drawn: Scene) =>
			stopsOf(drawn).map((stop) => [stop.key, stop.title, stop.items.map((item) => item.value)]);
		expect(said(scene)).toEqual(said(beside));
	});

	it.each([
		["a value is below zero", [{ label: "Refunds", value: -205 }, ...PAGES], {}],
		["the bars are read around a level", PAGES, { around: { value: 2000, label: "Average" } }],
	])(
		"goes back to names beside the bars when %s: a name cannot sit in a bar that runs left",
		(_name, rows, more) => {
			const options = { measure: visits, ...more };
			expect(barChart(rows, { ...options, names: "inside" }, env)).toEqual(
				barChart(rows, options, env),
			);
		},
	);
});

/** Four regions by a score: two above the average, one on it, one below. */
const REGIONS = [
	{ label: "North", value: 15.5 },
	{ label: "West", value: 13.6 },
	{ label: "South", value: 12.4 },
	{ label: "East", value: 9.8 },
];
const score = measure("Score");
const AVERAGE = { value: 12.4, label: "Average" };

/** Where the level's line stands across the picture: every piece of it at one place. */
function levelAt(scene: Scene): number {
	const places = new Set(of(scene, "zero", "line").flatMap((line) => [line.x1, line.x2]));
	expect(places.size).toBe(1);
	return first([...places]);
}

describe("bars around a level", () => {
	const scene = barChart(REGIONS, { measure: score, around: AVERAGE }, env);

	it("draws an upright line at the level, named with its value", () => {
		expect(texts(scene, "reference")).toEqual(["Average 12.4"]);
		const level = levelAt(scene);
		expect(level).toBeGreaterThan(scene.plot.x);
		expect(level).toBeLessThan(scene.plot.x + scene.plot.width);
	});

	it("runs each bar from the level to its value: right of the line above it, left below", () => {
		const level = levelAt(scene);
		const [north, west, south, east] = of(scene, "bar", "rect");
		expect([north?.x, west?.x]).toEqual([level, level]);
		expect(Number(east?.x) + Number(east?.width)).toBe(level);
		expect(Number(north?.width)).toBeGreaterThan(Number(west?.width));
		// A row exactly on the level is a hairline.
		expect(south?.width).toBe(1);
	});

	it("writes each bar's signed difference at its end, the value itself in the tooltip", () => {
		expect(texts(scene, "value")).toEqual(["15.5 (+3.1)", "13.6 (+1.2)", "12.4 (0)", "9.8 (−2.6)"]);
		const north = first(stopsOf(scene));
		expect(first(north.items).value).toBe("15.5");
		expect(first(north.items).aside).toBe("+3.1 vs Average 12.4");
	});

	it("counts its axis from the level: zero at the line, a sign on every other number", () => {
		const level = levelAt(scene);
		const ticks = of(scene, "tick", "text");
		expect(ticks.length).toBeGreaterThan(2);
		expect(ticks.filter((tick) => tick.x === level).map((tick) => tick.text)).toEqual(["0"]);
		expect(ticks.filter((tick) => tick.x > level).every((tick) => tick.text.startsWith("+"))).toBe(
			true,
		);
		expect(ticks.filter((tick) => tick.x < level).every((tick) => tick.text.startsWith("−"))).toBe(
			true,
		);
	});

	it.each([
		[
			"good above and bad below where up is better",
			{ better: "up" as const },
			[GOOD, GOOD, MUTED, BAD],
		],
		[
			"bad above and good below where down is better",
			{ better: "down" as const },
			[BAD, BAD, MUTED, GOOD],
		],
		[
			"the chart's own colour on both sides where neither is",
			{},
			["--dd-series-1", "--dd-series-1", MUTED, "--dd-series-1"],
		],
	])("colours each side by the measure, a row on the level grey: %s", (_name, style, fills) => {
		const drawn = barChart(REGIONS, { measure: measure("Score", style), around: AVERAGE }, env);
		expect(of(drawn, "bar", "rect").map((bar) => bar.fill)).toEqual(fills);
		expect(stopsOf(drawn).map((stop) => stop.items[0]?.color)).toEqual(fills);
	});

	it.each([
		[
			"a measure with no better way",
			{},
			"Bar chart of Score, 4 rows. 2 of 4 are above Average 12.4. Furthest above: North, +3.1. Furthest below: East, −2.6.",
		],
		[
			"a measure that is better up",
			{ better: "up" as const },
			"Bar chart of Score, 4 rows. 2 of 4 are above Average 12.4. Furthest above: North, +3.1, which is better. Furthest below: East, −2.6, which is worse.",
		],
	])(
		"says how many are above the level, and the furthest each way, of %s",
		(_name, style, summary) => {
			const drawn = barChart(REGIONS, { measure: measure("Score", style), around: AVERAGE }, env);
			expect(drawn.summary).toBe(summary);
		},
	);

	it("keeps room on both sides of the line when every row is on one side", () => {
		const above = REGIONS.map((region) => ({ ...region, value: region.value + 10 }));
		const drawn = barChart(above, { measure: score, around: AVERAGE }, env);
		const level = levelAt(drawn);
		expect(level - drawn.plot.x).toBeGreaterThan(drawn.plot.width / 10);
		expect(drawn.plot.x + drawn.plot.width - level).toBeGreaterThan(drawn.plot.width / 2);
	});

	it.each([
		[
			"in points when the host says how",
			{ points },
			["46% (+6 pts)", "30% (−10 pts)"],
			"+6 pts vs All plans 40%",
		],
		["as the value itself when it does not", {}, ["46%", "30%"], "vs All plans 40%"],
	])("writes a share's difference %s", (_name, more, written, aside) => {
		const rows = [
			{ label: "Starter", value: 0.46 },
			{ label: "Team", value: 0.3 },
		];
		const around = { value: 0.4, label: "All plans" };
		const drawn = barChart(rows, { measure: churn, around, ...more }, env);
		expect(texts(drawn, "value")).toEqual(written);
		expect(first(first(stopsOf(drawn)).items).aside).toBe(aside);
	});

	it("signs, colours and counts a difference in points that is written, though the two values read alike", () => {
		const rows = [
			{ label: "Starter", value: 0.12004 },
			{ label: "Team", value: 0.12 },
			{ label: "Scale", value: 0.11997 },
		];
		const thousandths = (size: number) => `${(size * 100).toFixed(3)} pts`;
		const around = { value: 0.12, label: "All plans" };
		const drawn = barChart(rows, { measure: churn, around, points: thousandths }, env);
		expect(rows.map((row) => churn.text(row.value))).toEqual(["12%", "12%", "12%"]);
		expect(texts(drawn, "value")).toEqual([
			"12% (+0.004 pts)",
			"12% (0.000 pts)",
			"12% (−0.003 pts)",
		]);
		expect(of(drawn, "bar", "rect").map((bar) => bar.fill)).toEqual([BAD, MUTED, GOOD]);
		expect(drawn.summary).toContain("1 of 3 is above All plans 12%");
	});

	it("names no line under the chart: the level is named on the picture", () => {
		expect(scene.footnote).toBeUndefined();
	});
});

describe("what the options refuse", () => {
	const rows = [{ label: "A", value: 3, against: 4 }];
	const bare = [{ label: "A", value: 3 }];

	it.each([
		["names inside with a goal", rows, { goal: true, names: "inside" as const }, "names"],
		["a goal with a level", bare, { goal: true, around: AVERAGE }, "goal"],
		["a row's own tick with a level", rows, { around: AVERAGE }, "rows[0].against"],
		[
			"a level that is not finite",
			bare,
			{ around: { value: Number.NaN, label: "Average" } },
			"around.value",
		],
	])("refuses %s, naming what to change", (_name, given, more, field) => {
		expect(() => barChart(given, { measure: score, ...more }, env)).toThrow(invalid(field));
	});

	it.each([
		["a place for names that is neither", { names: "within" }, "names"],
		["a goal that is not true or false", { goal: "yes" }, "goal"],
		["a level with no name", { around: { value: 3 } }, "around.label"],
	])("refuses %s", (_name, more, field) => {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- what a JavaScript caller may send
		const options = { measure: score, ...more } as BarOptions;
		expect(() => barChart(bare, options, env)).toThrow(invalid(field));
	});
});
