import { ROW_SIZES } from "@derive-to/dashboards-charts";
import type { TileAnswer } from "@derive-to/dashboards-core";
import { afterEach, describe, expect, it } from "vitest";
import { lyingHeight } from "../src/fit";
import { BarTile } from "../src/index";
import { draw, monthly, segmented } from "./draw";

// While a dashboard is read (`fit`), bars by category are as tall as their rows ask, up to the
// most a tile grows (`--dd-fit-most`), and say so on their root so the tile's row follows them.
// Bars over time, and any bars while a dashboard is edited, keep the box they were given.
// happy-dom has no layout, so these read what the tile sets, not what a browser would draw.

let drawn: ReturnType<typeof draw> | undefined;
afterEach(() => {
	drawn?.done();
	drawn = undefined;
});

/** Tasks by assignee: one bar for each of `count` people. */
function ranked(count: number): TileAnswer {
	return {
		...segmented,
		columns: [
			{ id: "d1", role: "dimension", label: "Assignee", type: "string", member: "task.assignee" },
			{ id: "m1", role: "measure", label: "Tasks", type: "int" },
		],
		rows: Array.from({ length: count }, (_, i) => [`person ${i + 1}`, count - i]),
	};
}

/** Tasks by status and priority, whose parts add up, so they stack. */
const stacked: TileAnswer = {
	...segmented,
	columns: segmented.columns.map((c) => (c.role === "measure" ? { ...c, additive: true } : c)),
};

const MOST = "var(--dd-fit-most, 560px)";

function parts(host: HTMLElement) {
	const root = host.querySelector<HTMLElement>(".dd-chart");
	const picture = host.querySelector<HTMLElement>(".dd-chart-picture");
	return { root, picture };
}

describe("the height bars by category ask for", () => {
	it("is 34 pixels a row, with room above and for the value axis under them", () => {
		// 4 above the plot, 3 rows of 34, the axis's 30 under them: 4 + 102 + 30.
		expect(lyingHeight(3, false)).toBe(136);
		// A legend under the axis takes a line of its own: 136 + 24.
		expect(lyingHeight(3, true)).toBe(160);
	});
});

describe("bars by category told to fit", () => {
	it.each([
		[3, 136],
		[12, 442],
		// Past the most a tile grows: the height asked is kept, and the theme's cap holds it.
		[40, 1394],
	])("with %i rows ask for %i pixels, up to the theme's most", (count, height) => {
		drawn = draw(BarTile, { answer: ranked(count), fit: true });
		const { root, picture } = parts(drawn.host);
		expect(root?.dataset.fit).toBe("content");
		expect(root?.style.height).toBe("auto");
		expect(picture?.style.height).toBe(`${height}px`);
		expect(picture?.style.maxHeight).toBe(MOST);
		expect(picture?.style.flex).toMatch(/^none$|^0 0 auto$/u);
	});

	it.each([
		["stacked", stacked],
		["side by side", segmented],
	] as const)("split %s count a row for each category, and the legend's line", (_how, answer) => {
		drawn = draw(BarTile, { answer, fit: true });
		const { root, picture } = parts(drawn.host);
		expect(root?.dataset.fit).toBe("content");
		// Two categories (open, done) and a legend for the priorities.
		expect(picture?.style.height).toBe(`${lyingHeight(2, true)}px`);
	});
});

describe("bars that keep the box they were given", () => {
	it.each([
		["over time, told to fit", { answer: monthly, fit: true }],
		["by category, not told to fit", { answer: ranked(12) }],
		["by category, told not to fit", { answer: ranked(12), fit: false }],
	] as const)("%s", (_case, props) => {
		drawn = draw(BarTile, props);
		const { root, picture } = parts(drawn.host);
		expect(root?.dataset.fit).toBeUndefined();
		expect(root?.style.height).toBe("");
		expect(picture?.style.height).toBe("");
		expect(picture?.style.maxHeight).toBe("");
	});
});

describe("a row of bars lying down", () => {
	it("is as tall as the charts kit draws one, read from that kit and not written down again", () => {
		expect(lyingHeight(8, false) - lyingHeight(7, false)).toBe(ROW_SIZES.most);
	});
});
