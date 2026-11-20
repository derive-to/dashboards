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
// it is not drawn for want of names, what its summary opens with (every measure named), how
// long many buckets take to build, and what a host's own words reach.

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

	// Six days with the third and fourth left out.
	const gapped = table([[10, 20, 0, 0, 30, 40]], { grain: "day", skip: [2, 3] });

	it("breaks the wash where the data skips a bucket, as the line breaks", () => {
		const scene = lineChart(gapped, { wash: true }, env);
		expect(times(first(of(scene, "wash", "path")).d, "M")).toBe(2);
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
		expect(texts(scene, "legend")).toEqual(["Series 1", "Series 2"]);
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

	it.each([
		["one measure is named once", ["Tasks", "Tasks", "Tasks"], "Line chart of Tasks, 3 series"],
		[
			"two measures are both named",
			["Tasks", "Hours", "Tasks"],
			"Line chart of Tasks and Hours, 3",
		],
	])("names every measure of its series: %s", (_name, labels, opening) => {
		const given = measured(table([[1], [2], [3]]), labels);
		expect(lineChart(given, {}, env).summary.startsWith(opening)).toBe(true);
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

describe("many buckets", () => {
	it("are drawn quickly: 2,000 buckets of 4 series in under a second", () => {
		const rows = Array.from({ length: 4 }, (_s, k) =>
			Array.from({ length: 2000 }, (_v, i) => i * (k + 1)),
		);
		const given = table(rows, { grain: "day" });
		const started = performance.now();
		lineChart(given, {}, env);
		expect(performance.now() - started).toBeLessThan(1000);
	});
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
