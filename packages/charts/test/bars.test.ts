import { describe, expect, it } from "vitest";
import { barChart, OTHER } from "../src/index";
import { count, env, first, of, stopsOf, texts, usd } from "./helpers";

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
	it("names the highest bar by value, whatever the order the rows are drawn in", () => {
		const scene = barChart(
			[
				{ label: "Small", value: 1 },
				{ label: "Big", value: 100 },
			],
			{ measure: usd, sort: "given" },
			env,
		);
		expect(scene.summary).toBe("Bar chart of Revenue, 2 rows. Highest: Big, $100.");
	});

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
