import { describe, expect, it } from "vitest";
import { gridChart, type Named, type Scene } from "../src/index";
import { LINE, TEXT } from "../src/theme";
import { count, env, first, of, sized, usd } from "./helpers";

// One case for each rule a grid keeps that a law over all data cannot say: what its summary
// says of rows that do not fit, how the size column is set, columns too many to give a cell its
// gap, labels that hold a separator, and the word over the columns.

/** The height a grid asks for; not a number when it asks for none, so no difference is made of it. */
const askedOf = (scene: Scene) => scene.natural ?? Number.NaN;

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
			`Heatmap of Revenue, 30 rows, ${String(shown)} shown, 2 columns. Highest: Cohort 29 · 2, $30. Lowest: Cohort 0 · 1, $0.`,
		);
	});

	it("with no room for any are not said: the summary describes the data, not the room", () => {
		const scene = gridChart(
			{ rows: labelled(["a", "b"]), columns: labelled(["1"]), values: [[1], [2]] },
			{ measure: usd, title: "Retention", subtitle: "By cohort" },
			sized(300, 90),
		);
		expect(scene.summary).toBe(
			"Heatmap of Revenue, 2 rows, 1 column. Highest: b · 1, $2. Lowest: a · 1, $1.",
		);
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

describe("the word over the columns", () => {
	/** A grid of discounts across and lengths down, with the word over its columns or without. */
	const discounts = (columnTitle?: string, at = env) =>
		gridChart(
			{
				rows: labelled(["1", "2"]),
				columns: labelled(["10", "20", "30"]),
				values: [
					[0.14, 0.2, 0.31],
					[0.22, 0.4, 0.49],
				],
			},
			{
				measure: usd,
				rowTitle: "Length, months",
				...(columnTitle === undefined ? {} : { columnTitle }),
			},
			at,
		);
	const titled = (scene: ReturnType<typeof gridChart>, text: string) =>
		of(scene, "column", "text").filter((node) => (node.full ?? node.text) === text);

	it("is drawn on a line of its own over the column names, from the first cell's left edge", () => {
		const scene = discounts("Discount");
		const word = first(titled(scene, "Discount"));
		const cells = of(scene, "cell", "rect");
		expect(word.x).toBe(Math.min(...cells.map((cell) => cell.x)));
		expect(word.anchor).toBe("start");
		expect([word.size, word.fill]).toEqual([TEXT.tick.size, TEXT.tick.fill]);
		const names = of(scene, "column", "text").filter((node) => node !== word);
		expect(names.map((name) => name.y - word.y)).toEqual(names.map(() => LINE.tick));
	});

	it("is not drawn when not given, and takes no room", () => {
		const bare = discounts();
		expect(of(bare, "column", "text").map((node) => node.text)).toEqual([
			"Length, months",
			"10",
			"20",
			"30",
		]);
		expect(discounts("Discount").plot.y - bare.plot.y).toBe(LINE.tick);
	});

	it("counts its line in the height the grid asks for", () => {
		expect(askedOf(discounts("Discount")) - askedOf(discounts())).toBe(LINE.tick);
	});

	it("is cut with an ellipsis when wider than the cells' stretch, and keeps its whole words", () => {
		const long = "Discount offered at the moment of cancellation, as a share of the price";
		const scene = discounts(long, sized(260, 300));
		const word = first(titled(scene, long));
		expect(word.full).toBe(long);
		expect(word.text.endsWith("…")).toBe(true);
		expect(env.measure(word.text, TEXT.tick)).toBeLessThanOrEqual(scene.plot.width);
	});
});
