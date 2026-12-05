import { describe, expect, it } from "vitest";
import { fromJanuary } from "../laws/every-kind-cases";
import {
	ChartInputError,
	gridChart,
	measure,
	type Named,
	type Scene,
	type TimeX,
} from "../src/index";
import { INK, LINE, MUTED, RULE, SURFACE, TEXT } from "../src/theme";
import { count, env, first, of, sized, stopsOf, table, texts, usd } from "./helpers";

// One case for each rule a grid keeps that a law over all data cannot say: what its summary
// says of rows that do not fit, how the size column is set, columns too many to give a cell its
// gap, labels that hold a separator, and the word over the columns.

/** The height a grid asks for; not a number when it asks for none, so no difference is made of it. */
const askedOf = (scene: Scene) => scene.natural ?? Number.NaN;

/** The numbers a path is written with, in order. */
const numbersIn = (d: string) =>
	[...d.matchAll(/-?\d+(?:\.\d+)?/gu)].map(([found]) => Number(found));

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
		expect(scene.summary).toBe(
			"Heatmap of Revenue, 2 rows, 1 column. Highest: b · 1, $2. Lowest: a · 1, $1.",
		);
	});
});

describe("a grid's highest and lowest cells in its summary", () => {
	const cells = (written?: (string | undefined)[][]) =>
		gridChart(
			{
				rows: labelled(["a", "b"]),
				columns: labelled(["x", "y"]),
				values: [
					[1, 2],
					[3, 4],
				],
				...(written === undefined ? {} : { texts: written }),
			},
			{ measure: usd },
			env,
		).summary;

	it("are named where each reads alone", () => {
		expect(cells()).toBe(
			"Heatmap of Revenue, 2 rows, 2 columns. Highest: b · y, $4. Lowest: a · x, $1.",
		);
	});

	it("are not named among cells the host's own words write alike", () => {
		// The cells were told apart by the measure's text and then written in the host's: "Lowest:
		// a · x, equal" beside three more cells that read "equal".
		expect(
			cells([
				["equal", "equal"],
				["equal", "equal"],
			]),
		).toBe("Heatmap of Revenue, 2 rows, 2 columns.");
		expect(
			cells([
				["low", "mid"],
				["mid", "top"],
			]),
		).toBe("Heatmap of Revenue, 2 rows, 2 columns. Highest: b · y, top. Lowest: a · x, low.");
		expect(
			cells([
				["low", "low"],
				["mid", "top"],
			]),
		).toBe("Heatmap of Revenue, 2 rows, 2 columns. Highest: b · y, top.");
	});
});

describe("the numbers in a grid's cells", () => {
	// $1,000,001, $1,000,400, $1,000,200 and $1,000,300 all write "$1M" short: four cells of four
	// values read the same. With room they are written in full; short only where full does not fit.
	const close = (at = sized(900, 300)) =>
		of(
			gridChart(
				{
					rows: labelled(["a", "b"]),
					columns: labelled(["x", "y"]),
					values: [
						[1_000_001, 1_000_400],
						[1_000_200, 1_000_300],
					],
				},
				{ measure: usd },
				at,
			),
			"value",
			"text",
		).map((node) => node.text);

	it("are written in full, as the table writes them, where every cell has the room", () => {
		expect(close()).toEqual([1_000_001, 1_000_400, 1_000_200, 1_000_300].map((v) => usd.text(v)));
	});

	it("stay short where a cell has no room for its number in full", () => {
		expect(new Set(close(sized(130, 300)))).toEqual(new Set([usd.tick(1_000_001)]));
	});

	it("are set at a tick's size and a value's weight: small enough to sit in air of their own, heavy enough to hold on any shade", () => {
		const scene = gridChart(
			{ rows: labelled(["a"]), columns: labelled(["x", "y"]), values: [[1, 2]] },
			{ measure: usd },
			sized(900, 300),
		);
		const set = { size: TEXT.tick.size, weight: TEXT.value.weight };
		expect(
			of(scene, "value", "text").map((node) => ({ size: node.size, weight: node.weight })),
		).toEqual([set, set]);
	});
});

describe("a grid's legend", () => {
	it("names its two ends as the cells that hold them are written, not to more figures than any cell shows", () => {
		// A rate's cells are written "16%" and "41%" by the host; the legend's own writing of
		// their values is to three figures.
		const scene = gridChart(
			{
				rows: labelled(["a"]),
				columns: labelled(["x", "y"]),
				values: [[0.155, 0.412]],
				texts: [["16%", "41%"]],
			},
			{
				measure: {
					...usd,
					tick: (v) => `${(v * 100).toFixed(1)}%`,
					text: (v) => `${(v * 100).toFixed(1)}%`,
				},
			},
			sized(900, 300),
		);
		const said = texts(scene, "legend");
		expect(said).toContain("16%");
		expect(said).toContain("41%");
		expect(said).not.toContain("15.5%");
		expect(said).not.toContain("41.2%");
	});
});

describe("the rows' names", () => {
	const months = (rows: readonly string[]) =>
		gridChart(
			{ rows: labelled(rows), columns: labelled(["x", "y"]), values: rows.map(() => [1, 2]) },
			{ measure: usd, rowTitle: "Length, months" },
			sized(900, 300),
		);

	it("stand against their cells where they are figures: a column of numbers is set from its end", () => {
		const scene = months(["1", "2", "12"]);
		const names = of(scene, "name", "text");
		// The column is as wide as the title over it; from its left a "7" stood that far from its row.
		expect(new Set(names.map((name) => name.anchor))).toEqual(new Set(["end"]));
		const edge = first(names).x;
		expect(edge).toBeGreaterThan(40);
		expect(new Set(names.map((name) => name.x))).toEqual(new Set([edge]));
		// The title over them ends on the same edge.
		const title = first(of(scene, "column", "text").filter((t) => t.text === "Length, months"));
		expect([title.anchor, title.x]).toEqual(["end", edge]);
	});

	it("are set from the left where they are words", () => {
		const names = of(months(["Discount", "Pause"]), "name", "text");
		expect(names.map((name) => [name.x, name.anchor])).toEqual([
			[0, "start"],
			[0, "start"],
		]);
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

	it.each([
		["a number", 42],
		["nothing", null],
		["a list", ["Discount"]],
	])(
		"is checked before it is read, as the rows' word is: %s is refused by name",
		(_what, given) => {
			// SAFETY: what a JavaScript host can pass. It drew a list as words and threw a raw
			// TypeError for a number.
			const wrong = () => discounts(given as unknown as string);
			expect(wrong).toThrow(ChartInputError);
			expect(wrong).toThrow(/columnTitle/u);
		},
	);
});

describe("a grid's legend where its ends are close", () => {
	// 1,001 and 1,004 both write "1K" short. The legend was dropped, as if they were one value.
	const close = (values: number[][], at = sized(640, 300)) =>
		gridChart(
			{
				rows: [{ label: "a" }, { label: "b" }],
				columns: [{ label: "x" }, { label: "y" }],
				values,
			},
			{ measure: usd },
			at,
		);
	const words = (scene: Scene) =>
		of(scene, "legend", "text")
			.toSorted((a, b) => a.x - b.x)
			.map((node) => node.text);

	it("writes them in full, so they read apart", () => {
		const ends = words(
			close([
				[1001, 1002],
				[1003, 1004],
			]),
		);
		expect(ends.slice(0, 2)).toEqual([usd.text(1001), usd.text(1004)]);
		expect(ends[0]).not.toBe(ends[1]);
	});

	it("frames its ramp with a hairline, so the palest step is seen on any surface", () => {
		// On a dark tile the first steps measured 1.1 and 1.4 to 1 against it: the scale seemed to
		// start partway along.
		const scene = close([
			[1, 20],
			[40, 90],
		]);
		const steps = of(scene, "legend", "rect");
		const frame = first(of(scene, "legend", "path"));
		expect(frame.stroke).toBe(RULE);
		expect(frame.fill).toBeUndefined();
		// The frame's corners, as its path writes them: left, top, right, bottom.
		const [left, top, right, bottom] = numbersIn(frame.d);
		const edges = {
			left: Math.min(...steps.map((step) => step.x)),
			right: Math.max(...steps.map((step) => step.x + step.width)),
			top: first(steps).y,
			bottom: first(steps).y + first(steps).height,
		};
		expect(left).toBeCloseTo(edges.left, 1);
		expect(top).toBeCloseTo(edges.top, 1);
		expect(right).toBeCloseTo(edges.right, 1);
		expect(bottom).toBeCloseTo(edges.bottom, 1);
	});

	it("is not drawn where they read alike even in full, or are one value", () => {
		expect(
			words(
				close([
					[5, 5],
					[5, 5],
				]),
			),
		).toEqual([]);
	});
});

describe("a grid's legend in a narrow picture", () => {
	// Long row names leave little room beside them. On a phone a weekly grid then had cells too
	// small for their numbers and no legend: its shades meant nothing.
	const regions = ["North America, enterprise", "Europe and the Middle East", "Asia Pacific"];
	const weekly = (width: number) =>
		gridChart(
			{
				rows: regions.map((label) => ({ label })),
				columns: Array.from({ length: 13 }, (_x, week) => ({ label: `W${String(week + 1)}` })),
				values: regions.map((_region, r) =>
					Array.from({ length: 13 }, (_x, week) => 827_000 + (r * 13 + week) * 32_000),
				),
			},
			{ measure: usd },
			sized(width, 300),
		);
	const legend = (scene: Scene) => of(scene, "legend", "text").toSorted((a, b) => a.x - b.x);

	/** Where a legend starts at a width: under the cells, at the picture's edge, or nowhere. */
	function startOf(width: number): "cells" | "edge" | "none" | "elsewhere" {
		const scene = weekly(width);
		const [low] = legend(scene);
		if (low === undefined) return "none";
		if (low.x === scene.plot.x) return "cells";
		return low.x === 0 ? "edge" : "elsewhere";
	}

	it("is drawn wherever the whole width has room for its numbers, from the picture's left edge when not beside the row names", () => {
		// From 220 pixels a picture holds two short amounts and the ramp between them.
		const starts = Array.from({ length: 12 }, (_x, step) => startOf(220 + step * 20));
		expect(starts).not.toContain("none");
		expect(starts).not.toContain("elsewhere");
		// The narrow ones start at the edge, the wide ones under the cells.
		expect(starts[0]).toBe("edge");
		expect(starts.at(-1)).toBe("cells");
	});

	it("starts under the cells' left edge where it fits there", () => {
		const scene = weekly(900);
		expect(first(legend(scene)).x).toBe(scene.plot.x);
	});

	it("is not drawn where even the whole width has no room for its numbers", () => {
		expect(legend(weekly(60))).toEqual([]);
	});
});

describe("a grid's column names where they do not fit their columns", () => {
	/** Two regions down and some plans across, in a phone's tile. */
	const byPlan = (plans: readonly string[], time?: TimeX) =>
		gridChart(
			{
				rows: labelled(["EU", "US"]),
				columns: labelled(plans),
				values: [plans.map((_p, i) => i + 1), plans.map((_p, i) => i + 5)],
			},
			{ measure: usd, columnTitle: "Plan", ...(time === undefined ? {} : { time }) },
			sized(300, 260),
		);
	/** The names over the columns: what each shows, and its whole name. */
	const names = (scene: Scene) =>
		of(scene, "column", "text")
			.filter((node) => (node.full ?? node.text) !== "Plan")
			.map((node) => ({ shown: node.text, whole: node.full ?? node.text }));

	it("names every column of a grid by two fields, each cut to its column, its whole name kept", () => {
		const plans = ["Basic", "Enterprise plus", "Professional", "Tiny"];
		const drawn = names(byPlan(plans));
		expect(drawn.map((name) => name.whole)).toEqual(plans);
		expect(drawn.filter((name) => name.shown !== name.whole).map((name) => name.whole)).toEqual([
			"Enterprise plus",
			"Professional",
		]);
		expect(drawn.every((name) => name.shown.replace("…", "").length >= 3)).toBe(true);
	});

	it("names the first and the last alone where two cut names would read alike", () => {
		const plans = ["Basic", "Enterprise plus", "Enterprise max", "Tiny"];
		expect(names(byPlan(plans)).map((name) => name.whole)).toEqual(["Basic", "Tiny"]);
	});

	it("names the first and the last alone where a column has no room for three letters", () => {
		const plans = Array.from({ length: 12 }, (_v, i) => `Enterprise ${String(i)}`);
		expect(names(byPlan(plans)).map((name) => name.whole)).toEqual([plans[0], plans.at(-1)]);
	});

	it("names the first and the last date alone over time: a date cut short says no date", () => {
		const months = fromJanuary([[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]]).x;
		const plans = months.buckets.map((bucket) => `${bucket.label} of the year`);
		const drawn = names(byPlan(plans, months));
		expect(drawn.length).toBeLessThanOrEqual(2);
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

// What a grid marks, and how strongly. From a pass over a customer's dashboards: a grid with a
// column of empty cells drew each as a dark box, as strong as the outline of its best cell, and
// in a narrow tile the legend had no room for the word that says what that outline is.

/** A grid of months by discounts, its last column empty but for its last row. */
const sparse = {
	rows: labelled(["1", "2", "3", "12"]),
	columns: labelled(["25", "50", "10"]),
	values: [
		[4, 9, null],
		[5, 8, null],
		[6, 30, null],
		[7, 10, 2],
	],
};

/** Whether a scene outlines its best cell, and whether its legend says what the outline is. */
const marked = (scene: Scene) => ({
	outlined: of(scene, "best", "path").length,
	keyed: texts(scene, "legend").includes("Highest"),
});

describe("what a grid marks", () => {
	it("draws a cell with no value as a muted dash where numbers are written, else in the hairline's colour", () => {
		const scene = gridChart(sparse, { measure: usd }, env);
		const written = [...of(scene, "grid", "text"), ...of(scene, "grid", "rect")];
		expect(written).toHaveLength(3);
		const dashes = of(scene, "grid", "text");
		expect(dashes.map((dash) => [dash.text, dash.fill])).toEqual(dashes.map(() => ["–", MUTED]));
		expect(of(scene, "grid", "rect").map((cell) => cell.stroke)).toEqual(
			of(scene, "grid", "rect").map(() => RULE),
		);
	});

	it("outlines its best cell and says so in its legend, where the legend has the room", () => {
		expect(marked(gridChart(sparse, { measure: usd }, env))).toEqual({ outlined: 1, keyed: true });
	});

	it("lays a hair of the surface inside the outline, so it reads on a cell as deep as its colour", () => {
		const scene = gridChart(sparse, { measure: usd }, env);
		const [ink] = of(scene, "best", "path");
		const hairs = of(scene, "best-hair", "path");
		expect(hairs.map((hair) => [hair.stroke, hair.strokeWidth])).toEqual([[SURFACE, 1]]);
		expect(ink?.stroke).toBe(INK);
	});

	it("outlines no cell where its legend has no room to say what the outline is", () => {
		const narrow = widths.map((width) =>
			marked(gridChart(sparse, { measure: usd }, sized(width, 300))),
		);
		// At every width the outline and its key come and go together.
		expect(narrow.filter((at) => (at.outlined === 1) !== at.keyed)).toEqual([]);
		// And there is a width with cells drawn that has no room for the key: no outline there.
		expect(narrow.some((at) => at.outlined === 0)).toBe(true);
		expect(narrow.some((at) => at.outlined === 1)).toBe(true);
	});

	it("leaves out the best cell's outline and its key when told another cell is the one marked", () => {
		const scene = gridChart(sparse, { measure: usd, best: false }, env);
		expect(marked(scene)).toEqual({ outlined: 0, keyed: false });
		// Nothing else of the picture changes: the same cells, the same range in the legend.
		const plain = gridChart(sparse, { measure: usd }, env);
		expect(of(scene, "cell", "rect")).toEqual(of(plain, "cell", "rect"));
	});
});

/** Widths from a wide tile down to one too narrow for a legend. */
const widths = [640, 520, 440, 380, 320, 260, 200];
