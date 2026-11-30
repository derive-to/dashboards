import type { ResultCell, ResultColumn } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ENGLISH } from "../src/messages";
import { TableTile } from "../src/renderers/index";
import { theme } from "./stylesheet";

afterEach(cleanup);

// A column whose values fall on both sides of zero (the total and Other left out): its bars run
// either way from a centre line, and its shade is two hues, each paler toward zero, the pair
// the heatmap tile wears for a range that crosses zero. It switches on the values, not on the
// column's `signed` flag. A column on one side of zero is drawn as it always was.

const int = (v: number): ResultCell => ({ t: "int", v: String(v) });

const columns: ResultColumn[] = [
	{ id: "d1", role: "dimension", label: "Plan", type: "string" },
	{ id: "c1", role: "calc", label: "Against average", type: "int" },
];

/** Rows of plans with the values given, then Other and the total. */
const rowsOf = (
	values: readonly (ResultCell | number)[],
	other: ResultCell | number,
	total: ResultCell | number,
): ResultCell[][] => [
	...values.map((value, at): ResultCell[] => [
		`Plan ${String(at + 1)}`,
		typeof value === "number" ? int(value) : value,
	]),
	[{ mark: "other" }, typeof other === "number" ? int(other) : other],
	[{ mark: "all" }, typeof total === "number" ? int(total) : total],
];

/** A difference from the average: 400, 100, -200, 0, a missing value; Other 50; the total -20. */
const CROSSING = rowsOf([400, 100, -200, 0, null], 50, -20);

function table(
	display: Record<string, unknown>,
	rows: ResultCell[][] = CROSSING,
	cols: ResultColumn[] = columns,
) {
	render(
		<TableTile
			answer={{ columns: cols, rows } as never}
			widget={{ kind: "table", queries: {}, display } as never}
			messages={ENGLISH}
			locale="en-US"
		/>,
	);
	return screen.getByRole("table");
}

/** Each body row's second cell. */
const cells = (view: HTMLElement) =>
	[...view.querySelectorAll("tbody tr")].map((row) => row.children[1] as HTMLElement);

/** Each row's bar: whether it runs from a centre line, which way, how far, and its tone. */
const barsOf = (view: HTMLElement) =>
	cells(view).map((cell) => {
		const bar = cell.querySelector<HTMLElement>(".dd-table-bar");
		if (bar === null) return "none";
		const from = bar.dataset.centred === "true" ? "centre" : "start";
		const way = bar.dataset.below === "true" ? "left" : "right";
		return `${from} ${way} ${bar.style.getPropertyValue("--dd-fill")} ${bar.dataset.tone ?? ""}`;
	});

/** Each row's shade: its hue's side and its depth, or plain. */
const shadesOf = (view: HTMLElement) =>
	cells(view).map((cell) => {
		if (cell.dataset.heat !== "true") return "plain";
		const side = cell.dataset.below === "true" ? "below" : "above";
		return `${side} ${cell.style.getPropertyValue("--dd-heat")}`;
	});

describe("a table's bars in a column on both sides of zero", () => {
	it("run right from a centre line above zero and left below it, each as long as its size beside the column's largest on either side", () => {
		const view = table({ bars: ["c1"] });
		expect(barsOf(view)).toEqual([
			"centre right 100% series",
			"centre right 25% series",
			"centre left 50% negative",
			"centre right 0% series",
			"none",
			"centre right 12.5% other",
			"none",
		]);
	});

	it("keep a tiny value on the small side as its own short bar, measured against the large side's largest", () => {
		const view = table({ bars: ["c1"] }, rowsOf([1000, -2], 10, 1008));
		expect(barsOf(view).slice(0, 2)).toEqual([
			"centre right 100% series",
			"centre left 0.2% negative",
		]);
	});

	it("measure a percent against the column's largest size, not against the whole a rate is a part of", () => {
		const change: ResultColumn[] = [
			columns[0] as ResultColumn,
			{ id: "c1", role: "calc", label: "Change", type: "decimal", format: "percent" },
		];
		const rows: ResultCell[][] = [
			["Plan 1", 12.5],
			["Plan 2", -5],
			["Plan 3", 2.5],
			[{ mark: "other" }, 1],
			[{ mark: "all" }, 3],
		];
		expect(barsOf(table({ bars: ["c1"] }, rows, change))).toEqual([
			"centre right 100% series",
			"centre left 40% negative",
			"centre right 20% series",
			"centre right 8% other",
			"none",
		]);
	});

	it("draw Other below zero to the left, in its grey", () => {
		const view = table({ bars: ["c1"] }, rowsOf([40, -10], -30, 0));
		expect(barsOf(view)[2]).toBe("centre left 75% other");
	});

	it("are drawn as before in a column on one side of zero: all above, or all below in the warning tone", () => {
		expect(barsOf(table({ bars: ["c1"] }, rowsOf([400, 100, 0], 50, 550)))).toEqual([
			"start right 100% series",
			"start right 25% series",
			"start right 0% series",
			"start right 12.5% other",
			"none",
		]);
		cleanup();
		expect(barsOf(table({ bars: ["c1"] }, rowsOf([-400, -100], -50, -550)))).toEqual([
			"start right 100% negative",
			"start right 25% negative",
			"start right 12.5% other",
			"none",
		]);
	});

	it("switch on the rows' values alone: Other or the total below zero beside rows above it leave the column on one side", () => {
		const view = table({ bars: ["c1"] }, rowsOf([400, 100], -50, -10));
		expect(barsOf(view)).toEqual([
			"start right 100% series",
			"start right 25% series",
			"start right 12.5% other",
			"none",
		]);
	});

	it("switch on the values, not on the column's signed flag", () => {
		const signed: ResultColumn[] = [
			columns[0] as ResultColumn,
			{ ...(columns[1] as ResultColumn), signed: true },
		];
		const one = table({ bars: ["c1"] }, rowsOf([400, 100], 50, 550), signed);
		expect(barsOf(one)[0]).toBe("start right 100% series");
		cleanup();
		const both = table({ bars: ["c1"] });
		expect(barsOf(both)[0]).toBe("centre right 100% series");
	});

	it("leave a column of dots on its own scale, whatever the sign of its values", () => {
		const view = table({ dots: ["c1"] });
		const centred = view.querySelectorAll('.dd-table-bar[data-centred="true"]');
		expect(centred).toHaveLength(0);
	});

	it("say just what the number says, to the eye and to a screen reader", () => {
		const plain = cells(table({})).map((cell) => cell.textContent);
		cleanup();
		const barred = cells(table({ bars: ["c1"], heat: ["c1"] })).map((cell) => cell.textContent);
		expect(barred).toEqual(plain);
		expect(plain.slice(0, 3)).toEqual(["400", "100", "−200"]);
	});
});

describe("a table's shade in a column on both sides of zero", () => {
	it("is two hues, each paler toward zero: as deep as a value's size beside the largest on either side; the total and a missing value are plain", () => {
		const view = table({ heat: ["c1"] });
		expect(shadesOf(view)).toEqual([
			"above 1",
			"above 0.25",
			"below 0.5",
			"above 0",
			"plain",
			"above 0.13",
			"plain",
		]);
	});

	it("keeps a tiny value on the small side palest, in its own hue", () => {
		const view = table({ heat: ["c1"] }, rowsOf([1000, -2], 10, 1008));
		expect(shadesOf(view).slice(0, 2)).toEqual(["above 1", "below 0"]);
	});

	it("is one hue from the column's least to its most in a column on one side of zero", () => {
		const view = table({ heat: ["c1"] }, rowsOf([-400, -100, -300], -50, -850));
		expect(shadesOf(view)).toEqual(["above 0", "above 0.86", "above 0.29", "above 1", "plain"]);
	});
});

describe("the theme's shade of a cell below zero", () => {
	/** Every strength a heat cell is laid at, at its deepest, in percent. */
	const deepest = [...theme.matchAll(/calc\((\d+)% \+ var\(--dd-heat\) \* (\d+)%\)/gu)].map(
		(found) => Number(found[1]) + Number(found[2]),
	);

	it("is the heatmap's second colour, and the shade's colour is the first's elsewhere", () => {
		expect(theme).toMatch(
			/td\[data-heat="true"\]\[data-below="true"\] \{\s*--dd-heat-hue: var\(--dd-series-2/u,
		);
		expect(deepest.length).toBeGreaterThan(0);
		expect([...theme.matchAll(/var\(--dd-series-1, var\(--dd-accent\)\) calc\(/gu)]).toEqual([]);
	});

	// As a heatmap's cell does, a table's runs to the colour itself, and its words turn white or
	// dark by the colour it has (the palette law in packages/charts holds the turn).
	it("runs to the colour itself, its words white or dark by the shade", () => {
		expect(new Set(deepest)).toEqual(new Set([100]));
		expect(theme).toMatch(
			/td\[data-heat="true"\] \{\s*color: oklch\(from var\(--dd-heat-fill\) clamp\(0\.2, \(0\.72 - l\)/u,
		);
	});
});
