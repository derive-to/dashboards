import { describe, expect, it } from "vitest";
import { gridChart, measure, type Named } from "../src/index";
import { TEXT } from "../src/theme";
import { count, env, first, of, sized, stopsOf, table, texts, usd } from "./helpers";

// One case for each rule a grid keeps that a law over all data cannot say: what its summary
// says of rows that do not fit, how the size column is set, columns too many to give a cell its
// gap, and labels that hold a separator.

/** Rows or columns known by their labels alone. */
const labelled = (labels: readonly string[]): Named[] => labels.map((label) => ({ label }));

describe("rows that do not fit", () => {
	it("are said in the summary: how many there are, and how many are shown", () => {
		const rows = labelled(Array.from({ length: 30 }, (_v, i) => `Cohort ${String(i)}`));
		const scene = gridChart(
			{ rows, columns: labelled(["1", "2"]), values: rows.map((_r, i) => [i, i + 1]) },
			{ measure: usd },
			env,
		);
		const shown = count(scene, "name");
		expect(shown).toBeLessThan(30);
		expect(scene.summary).toBe(
			`Heatmap of Revenue, 30 rows, ${String(shown)} shown, 2 columns. Highest: Cohort 29 · 2, $30.`,
		);
	});

	it("say how tall the grid would draw them all, which a box that can grow takes", () => {
		const rows = labelled(Array.from({ length: 13 }, (_v, i) => `Person ${String(i)}`));
		const data = { rows, columns: labelled(["1", "2"]), values: rows.map((_r, i) => [i, i + 1]) };
		const cut = gridChart(data, { measure: usd }, sized(375, 200));
		expect(count(cut, "name")).toBeLessThan(13);
		const grown = gridChart(data, { measure: usd }, sized(375, Number(cut.wants)));
		expect(count(grown, "name")).toBe(13);
		// The same at the height it asked for: a box that grew to it keeps it.
		expect(grown.wants).toBe(cut.wants);
	});

	it("with no room for any are not said: the summary describes the data, not the room", () => {
		const scene = gridChart(
			{ rows: labelled(["a", "b"]), columns: labelled(["1"]), values: [[1], [2]] },
			{ measure: usd, title: "Retention", subtitle: "By cohort" },
			sized(300, 90),
		);
		expect(scene.summary).toBe("Heatmap of Revenue, 2 rows, 1 column. Highest: b · 1, $2.");
	});
});

describe("the size column", () => {
	it("is set in the small grey style, under its title", () => {
		const scene = gridChart(
			{ rows: labelled(["a", "b"]), columns: labelled(["1"]), values: [[1], [2]] },
			{ measure: usd, sizes: ["300", "1,200"], sizeTitle: "Size" },
			env,
		);
		const sizes = of(scene, "size", "text");
		expect(sizes.map((n) => n.text)).toEqual(["300", "1,200"]);
		expect(sizes.map((n) => [n.size, n.fill])).toEqual([
			[TEXT.tick.size, TEXT.tick.fill],
			[TEXT.tick.size, TEXT.tick.fill],
		]);
	});
});

describe("very many columns", () => {
	it("still give every cell some width", () => {
		const scene = gridChart(
			{
				rows: labelled(["a", "b"]),
				columns: labelled(Array.from({ length: 400 }, (_v, i) => String(i))),
				values: [Array.from({ length: 400 }, (_v, i) => i), Array.from({ length: 400 }, () => 1)],
			},
			{ measure: usd },
			env,
		);
		expect(Math.min(...of(scene, "cell", "rect").map((n) => n.width))).toBeGreaterThan(0);
	});
});

describe("a row and a column whose labels hold a separator", () => {
	it("are told apart from another pair that joins to the same words", () => {
		const scene = gridChart(
			{
				rows: labelled(["a · b", "a"]),
				columns: labelled(["c", "b · c"]),
				values: [
					[1, null],
					[null, 2],
				],
			},
			{ measure: usd },
			env,
		);
		const keys = of(scene, "cell", "rect").map((cell) => cell.key);
		expect(keys).toHaveLength(2);
		expect(new Set(keys).size).toBe(2);
	});
});

describe("a cell's number", () => {
	it("is written as its row of the table writes it: one writer for the picture and the table", () => {
		const scene = gridChart(
			{ rows: labelled(["a"]), columns: labelled(["1", "2"]), values: [[0.125, 0.5]] },
			{ measure: measure("Rate") },
			env,
		);
		const cells = texts(scene, "value");
		expect(cells).toHaveLength(2);
		expect(cells).toEqual(stopsOf(scene).map((stop) => first(stop.items).value));
	});
});

describe("a column whose period is still running", () => {
	it("says so far to a pointer and in the table's head", () => {
		const { x } = table([[1, 2, 3]], { running: true });
		const columns = x.buckets.map((bucket) => ({ label: bucket.label }));
		const scene = gridChart(
			{ rows: labelled(["a"]), columns, values: [[1, 2, 3]] },
			{ measure: usd, time: x },
			env,
		);
		expect(stopsOf(scene).map((stop) => stop.note)).toEqual([undefined, undefined, "so far"]);
		expect(scene.hover?.matrix?.columns.at(-1)?.label).toContain("so far");
	});
});
