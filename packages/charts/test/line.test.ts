import { describe, expect, it } from "vitest";
import {
	columnChart,
	ENGLISH,
	lineChart,
	measure,
	OTHER,
	SURFACE,
	type TimeTable,
} from "../src/index";
import { TEXT } from "../src/theme";
import {
	count,
	env,
	first,
	of,
	overlappingTexts,
	renamed,
	sized,
	stopsOf,
	table,
	textRuns,
	texts,
	times,
} from "./helpers";

// One case for each rule a line chart keeps that a law over all data cannot say: how a period
// that is not whole is drawn, where a line breaks, what is grey, how a line is named and when
// it is not drawn for want of names, what its summary opens with (two measures joined), and
// what a host's own words reach.

describe("a period still running", () => {
	const scene = lineChart(table([[10, 20, 30, 12]], { running: true }), {}, env);

	it("is a dotted last step and a hollow end dot, and says so far to a pointer and a reader", () => {
		expect(of(scene, "line", "path").map((n) => n.dash)).toEqual([undefined, "1 5"]);
		expect(first(of(scene, "end", "circle"))).toMatchObject({
			fill: SURFACE,
			stroke: "--dd-series-1",
		});
		expect(stopsOf(scene).map((s) => s.note)).toEqual([undefined, undefined, undefined, "so far"]);
		expect(scene.summary).toContain("went from $10 to $12 so far");
	});

	it("says so far beside each name's last value, which is not final", () => {
		const two = lineChart(
			table(
				[
					[10, 20, 30, 12],
					[5, 6, 7, 1],
				],
				{ running: true },
			),
			{},
			env,
		);
		expect(texts(two, "end-label").filter((text) => text.endsWith(" so far"))).toHaveLength(2);
		const whole = lineChart(
			table([
				[10, 20, 30, 12],
				[5, 6, 7, 1],
			]),
			{},
			env,
		);
		expect(texts(whole, "end-label").some((text) => text.includes("so far"))).toBe(false);
	});

	it("names the series in a legend by their names alone, a running period or not", () => {
		const values = [
			[10, 20, 30, 12],
			[5, 6, 7, 1],
		];
		const narrow = sized(360, 240);
		const two = lineChart(table(values, { running: true }), {}, narrow);
		expect(count(two, "end-label")).toBe(0);
		const named = texts(two, "legend");
		expect(named.length).toBeGreaterThan(0);
		expect(named.some((text) => text.includes("so far"))).toBe(false);
		expect(texts(lineChart(table(values), {}, narrow), "legend")).toEqual(named);
	});
});

describe("a period the data starts part of the way into", () => {
	it("is a dotted first step, and says so to a pointer", () => {
		const scene = lineChart(table([[4, 20, 30, 40]], { late: true }), {}, env);
		expect(of(scene, "line", "path").map((n) => n.dash)).toEqual([undefined, "1 5"]);
		expect(first(stopsOf(scene)).note).toBe("part of the period");
	});
});

describe("a value or a bucket that is missing", () => {
	it("breaks the line, and a value alone between gaps is a dot", () => {
		const scene = lineChart(table([[10, null, 30, null, 50, 60]]), { wash: false }, env);
		const line = first(of(scene, "line", "path"));
		// Three runs: two values alone, then the last two joined. Nothing is drawn across a gap.
		expect(times(line.d, "M")).toBe(3);
		expect(times(line.d, "L")).toBe(1);
		expect(count(scene, "dot")).toBe(2);
	});

	it("joined, is one line over the gap, dotted into a period still running, and no dots", () => {
		const values = table([[null, 10, null, 30, null, 60]], { running: true });
		const scene = lineChart(values, { wash: false, joinGaps: true }, env);
		const lines = of(scene, "line", "path");
		expect(lines.map((line) => [times(line.d, "M"), times(line.d, "L")])).toEqual([
			[1, 1],
			[1, 1],
		]);
		expect(lines.map((line) => line.dash)).toEqual([undefined, "1 5"]);
		expect(count(scene, "dot")).toBe(0);
		// A pointer still finds no value where there is none.
		expect(stopsOf(scene).map((stop) => stop.items.length)).toEqual([0, 1, 0, 1, 0, 1]);
	});
});

describe("the wash under a line", () => {
	it("fills down to zero, and is not drawn where the axis leaves zero out", () => {
		const low = lineChart(table([[0, 4, 12, 8]]), {}, env);
		const zero = first(of(low, "zero", "line"));
		const ys = [...first(of(low, "wash", "path")).d.matchAll(/,(-?[\d.]+)/gu)].map((m) =>
			Number(m[1]),
		);
		const bottom = Math.max(...ys);
		expect(bottom).toBeCloseTo(zero.y1, 0);
		// Values far above zero: an axis from 900, where a wash to its floor would say 900 is nothing.
		const high = lineChart(table([[950, 990, 1000, 960]]), {}, env);
		expect(of(high, "zero", "line")).toHaveLength(0);
		expect(of(high, "wash", "path")).toHaveLength(0);
	});
});

describe("focus", () => {
	it("draws every series out of focus in the Other grey, at full strength", () => {
		const two = table([
			[1, 2],
			[2, 3],
		]);
		const scene = lineChart(two, { focus: ["s1"] }, env);
		const lines = of(scene, "line", "path");
		expect(lines.map((n) => n.stroke)).toEqual([OTHER, "--dd-series-2"]);
		expect(lines.map((n) => n.opacity)).toEqual([undefined, undefined]);
		expect(scene.summary).toContain("In focus: Series 2.");
	});
});

describe("names", () => {
	it("at a line's end: the name is plain and the value carries the weight", () => {
		const two = table([
			[1, 2],
			[2, 3],
		]);
		const runs = textRuns(lineChart(two, { naming: "end" }, env), "end-label");
		expect(runs).toEqual([
			{ text: "Series 1", fill: TEXT.name.fill },
			{ text: " $2", fill: TEXT.value.fill, weight: TEXT.value.weight },
		]);
	});

	it("go in a legend when asked for at the ends with no room there", () => {
		const many = table(Array.from({ length: 30 }, (_v, i) => [i, i + 1, i + 2]));
		const scene = lineChart(many, { naming: "end" }, env);
		expect(count(scene, "end-label")).toBe(0);
		expect(count(scene, "legend")).toBeGreaterThan(0);
	});

	it("at the ends keep a short name whole: two series named EU and US are both named", () => {
		const regions = renamed(
			table([
				[1, 2, 3],
				[2, 3, 4],
			]),
			["EU", "US"],
		);
		const scene = lineChart(regions, { naming: "end" }, env);
		expect(texts(scene, "end-label")).toEqual(["EU $3", "US $4"]);
	});

	it.each([
		["a line chart's are short strokes", lineChart, "line"],
		["a column chart's are squares", columnChart, "rect"],
	] as const)("in a legend show the mark they stand for: %s", (_name, chart, shape) => {
		const two = table([
			[1, 2],
			[3, 4],
		]);
		const scene = chart(two, { naming: "legend" }, env);
		expect(of(scene, "legend", shape)).toHaveLength(2);
		// A stack of columns is named from its top down, as it reads; lines in the order given.
		expect(texts(scene, "legend").toSorted()).toEqual(["Series 1", "Series 2"]);
	});

	it("in a legend held to two rows name the first that fit and count the rest", () => {
		const many = table(Array.from({ length: 12 }, (_v, i) => [i, i + 1, i + 2]));
		const scene = lineChart(many, { naming: "legend" }, sized(300, 240));
		const named = texts(scene, "legend").length;
		expect(named).toBeLessThan(12);
		expect(texts(scene, "more")).toEqual([`and ${String(12 - named)} more`]);
	});

	it.each([
		["several series are not drawn: their colours would name nothing", 3, ["header"]],
		[
			"one series gives its legend up and is drawn",
			1,
			["header", "grid", "tick", "series", "zero"],
		],
	])("with no room for any legend row: %s", (_name, series, parts) => {
		const given = table(Array.from({ length: series }, (_v, i) => [i, i + 1, i + 2]));
		const scene = lineChart(given, { naming: "legend", title: "Revenue" }, sized(400, 100));
		expect([...new Set(scene.nodes.map((n) => n.part))]).toEqual(parts);
	});
});

describe("its summary", () => {
	it.each([
		["one bucket says its one period once", [[10]], "Line chart of Revenue, January 2026."],
		[
			"several series are counted",
			[
				[10, 20, 30],
				[1, 2, 3],
			],
			"Line chart of Revenue, 2 series, January 2026 to March 2026.",
		],
	])("opens with what it is, of what and over what: %s", (_name, values, opening) => {
		expect(lineChart(table(values), {}, env).summary.startsWith(opening)).toBe(true);
	});

	it("joins two measures' names with and", () => {
		const given = measured(table([[1], [2], [3]]), ["Tasks", "Hours", "Tasks"]);
		expect(lineChart(given, {}, env).summary.startsWith("Line chart of Tasks and Hours, 3")).toBe(
			true,
		);
	});
});

/** The table with each series in a measure of its own label, in order. */
const measured = (given: TimeTable, labels: readonly string[]): TimeTable => ({
	...given,
	series: given.series.map((s, i) => ({
		...s,
		measure: measure(labels[i] ?? "", { whole: true }),
	})),
});

describe("a host's own words", () => {
	const given = table([[10, 20, 30]]);
	const worded: TimeTable = {
		x: { ...given.x, titles: ["Spring", "Summer", "Autumn"] },
		series: [{ ...first(given.series), texts: ["ten", "twenty", "thirty"] }],
	};
	const scene = lineChart(worded, {}, env);

	it("for a value and a bucket are what the tooltip and the summary say", () => {
		expect(stopsOf(scene).map((s) => s.title)).toEqual(["Spring", "Summer", "Autumn"]);
		expect(stopsOf(scene).map((s) => first(s.items).value)).toEqual(["ten", "twenty", "thirty"]);
		expect(scene.summary).toContain("Spring to Autumn");
		expect(scene.summary).toContain("went from ten to thirty");
	});

	it("in another language are the words a pointer finds: so far, and the period before", () => {
		const words = { ...ENGLISH, soFar: "bisher", before: (value: string) => `vorher ${value}` };
		const open = table([[10, 20, 30]], { running: true });
		const before = { ...open, series: [{ ...first(open.series), previous: [5, 6, 7] }] };
		const german = lineChart(before, {}, { ...env, words });
		expect(first(stopsOf(german).slice(-1)).note).toBe("bisher");
		expect(first(first(stopsOf(german)).items).aside).toBe("vorher $5");
	});
});

describe("references", () => {
	it("cut a name too long for the plot, and keep its value whole after it", () => {
		const long = "A goal with a name far too long for any plot to hold ".repeat(4);
		const scene = lineChart(
			table([[10, 20, 30]]),
			{ references: [{ value: 20, label: long }] },
			env,
		);
		const name = first(texts(scene, "reference"));
		expect(name).toMatch(/^A goal.*… \$20$/u);
		expect(env.measure(name, { size: TEXT.tick.size })).toBeLessThan(scene.plot.width);
	});

	it("at the same height keep their names clear of each other", () => {
		const references = [
			{ value: 20, label: "Goal" },
			{ value: 20, label: "Plan" },
		];
		const scene = lineChart(table([[10, 20, 30]]), { references }, env);
		expect(texts(scene, "reference")).toHaveLength(2);
		expect(overlappingTexts(scene, env.measure)).toEqual([]);
	});
});
