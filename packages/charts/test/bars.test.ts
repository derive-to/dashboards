import { describe, expect, it } from "vitest";
import { barChart, ENGLISH, MUTED, OTHER, SURFACE } from "../src/index";
import { count, env, first, of, sized, stopsOf, texts, usd } from "./helpers";

// One case for each rule ranked bars keep that a law over all data cannot say: a missing value,
// what the chart says of itself (one of a thing counted as one), the zero line, what is grey and
// how a focus is matched, how wide the names' column is, and a row's own key and text.

describe("a missing value", () => {
	it("leaves its row named but with no bar", () => {
		const scene = barChart(
			[
				{ label: "A", value: 3 },
				{ label: "B", value: null },
			],
			{ measure: usd },
			env,
		);
		expect(texts(scene, "name")).toEqual(["A", "B"]);
		expect(count(scene, "bar")).toBe(1);
	});
});

describe("what the chart says of itself", () => {
	it.each([
		["one row is one row", [3], "Bar chart of Revenue, 1 row."],
		["one row with no value is one row", [3, null], "No value: 1 row."],
	])("counts one of a thing as one: %s", (_name, values, words) => {
		const rows = values.map((value, i) => ({ label: `R${String(i)}`, value }));
		expect(barChart(rows, { measure: usd }, env).summary).toContain(words);
	});

	it("says how many rows there are, and how many are shown", () => {
		const rows = Array.from({ length: 30 }, (_v, i) => ({ label: `Row ${String(i)}`, value: i }));
		const scene = barChart(rows, { measure: usd }, env);
		expect(scene.summary).toContain(`30 rows, ${String(count(scene, "bar"))} shown`);
	});
});

describe("rows with no room", () => {
	it("say how tall the chart would draw them all, which a box that can grow takes", () => {
		const rows = Array.from({ length: 30 }, (_v, i) => ({ label: `Row ${String(i)}`, value: i }));
		const cut = barChart(rows, { measure: usd }, env);
		expect(count(cut, "bar")).toBeLessThan(30);
		expect(cut.wants).toBeGreaterThan(env.height);
		const grown = barChart(rows, { measure: usd }, { ...env, height: Number(cut.wants) });
		expect(count(grown, "bar")).toBe(30);
		// The same at the height it asked for: a box that grew to it keeps it.
		expect(grown.wants).toBe(cut.wants);
	});
});

describe("the mark each bar is read against", () => {
	const rows = [
		{ label: "low", value: 9, against: 14 },
		{ label: "urgent", value: 1, against: 2 },
	];

	it("is drawn as context: thin, in the quiet ink over a ring of the surface, about as tall as its bar", () => {
		const scene = barChart(rows, { measure: usd, againstLabel: "90th percentile" }, env);
		const ticks = of(scene, "against", "line");
		// A ring and a tick for each of the two rows.
		expect(ticks.map((tick) => tick.stroke)).toEqual([SURFACE, MUTED, SURFACE, MUTED]);
		const tick = first(ticks.filter((line) => line.stroke === MUTED));
		expect(tick.strokeWidth).toBeLessThan(2);
		// A tick thicker and taller than the bars was the heaviest mark on the chart: it is
		// a bar's height and a hair over, never a row's.
		const tall = tick.y2 - tick.y1;
		expect(tall).toBeGreaterThan(8);
		expect(tall).toBeLessThan(scene.plot.height / rows.length);
	});

	it("is named under the chart, so a line on a bar is never a mark with no name", () => {
		const scene = barChart(rows, { measure: usd, againstLabel: "90th percentile" }, env);
		expect(scene.footnote).toBe("The line on each bar: 90th percentile");
		const translated = {
			...env,
			words: { ...ENGLISH, against: (what: string) => `Linie: ${what}` },
		};
		expect(barChart(rows, { measure: usd, againstLabel: "p90" }, translated).footnote).toBe(
			"Linie: p90",
		);
	});

	it("says nothing where no bar has one", () => {
		const plain = rows.map(({ label, value }) => ({ label, value }));
		expect(barChart(plain, { measure: usd, againstLabel: "p90" }, env).footnote).toBeUndefined();
	});
});

describe("the zero line", () => {
	it.each([
		["a bar runs left of zero", [5, -3]],
		["every bar starts at zero", [5, 3]],
	])("is drawn when %s", (_name, values) => {
		const rows = values.map((value, i) => ({ label: `R${String(i)}`, value }));
		expect(count(barChart(rows, { measure: usd }, env), "zero")).toBe(1);
	});
});

describe("focus", () => {
	it.each([
		["its label, when it has no key", [{ label: "A" }, { label: "B" }], "B"],
		[
			"its key, when it has one",
			[
				{ label: "A", key: "a" },
				{ label: "B", key: "b" },
			],
			"b",
		],
	])("matches a row by %s: the rest are the Other grey, and it is said", (_name, named, focus) => {
		const rows = named.map((row, i) => ({ ...row, value: 3 - i }));
		const scene = barChart(rows, { measure: usd, focus: [focus] }, env);
		expect(of(scene, "bar", "rect").map((n) => n.fill)).toEqual([OTHER, "--dd-series-1"]);
		expect(scene.summary).toContain("In focus: B.");
	});
});

describe("the names' column, with rows left out for room", () => {
	it("is as wide as the names of the rows drawn need, not a row left out", () => {
		const short = Array.from({ length: 30 }, (_v, i) => ({
			label: `Row ${String(i)}`,
			value: 100 - i,
		}));
		const long = { label: "A row whose name is far longer than any row drawn", value: 1 };
		const cut = barChart([...short, long], { measure: usd }, env);
		const drawn = barChart(short.slice(0, count(cut, "bar")), { measure: usd }, env);
		expect(first(of(cut, "zero", "line")).x1).toBe(first(of(drawn, "zero", "line")).x1);
	});

	it("in a small box keeps every bar's name beside its number, cut to the room", () => {
		const rows = [
			{ label: "Refunds", value: -205 },
			{ label: "Fees", value: 0.004 },
			{ label: "Sales", value: 1200 },
			{ label: "Tax", value: -30.5 },
		];
		const small = barChart(rows, { measure: usd }, sized(180, 100));
		const bars = count(small, "bar");
		expect(bars).toBeGreaterThan(0);
		expect(texts(small, "value")).toHaveLength(bars);
		expect(texts(small, "name").filter((name) => name !== "")).toHaveLength(bars);
	});
});

describe("a row's own words", () => {
	const scene = barChart(
		[
			{ label: "Alpha", key: "plan-a", value: 0.1, text: "0.1000 exactly" },
			{ label: "Beta", value: 0.05 },
		],
		{ measure: usd },
		env,
	);

	it("its text is what is written on its bar, in its tooltip and in the summary", () => {
		expect(texts(scene, "value")).toContain("0.1000 exactly");
		expect(first(first(stopsOf(scene)).items).value).toBe("0.1000 exactly");
		expect(scene.summary).toContain("Highest: Alpha, 0.1000 exactly.");
	});

	it("its key is its stop's key, else its label; what a stop holds is its value", () => {
		expect(stopsOf(scene).map((s) => s.key)).toEqual(["plan-a", "Beta"]);
		expect(stopsOf(scene).map((s) => s.items.map((item) => item.key))).toEqual([
			["value"],
			["value"],
		]);
	});

	it("that are empty are no words: the measure writes its value", () => {
		const rows = [
			{ label: "A", value: 3, text: "" },
			{ label: "B", value: 1 },
		];
		const blank = barChart(rows, { measure: usd }, env);
		expect(first(first(stopsOf(blank)).items).value).toBe("$3");
		expect(texts(blank, "value")).toEqual(["$3", "$1"]);
		expect(blank.summary).toContain("Highest: A, $3.");
	});
});
