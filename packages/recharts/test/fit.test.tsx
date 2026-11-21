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
		expect(lyingHeight(3)).toBe(136);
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
	] as const)(
		"split %s count a row for each category, and keep their legend out of the picture",
		(_how, answer) => {
			drawn = draw(BarTile, { answer, fit: true });
			const { root, picture } = parts(drawn.host);
			expect(root?.dataset.fit).toBe("content");
			// Two categories (open, done): the priorities' legend takes none of their room.
			expect(picture?.style.height).toBe(`${lyingHeight(2)}px`);
			expect(root?.querySelector(":scope > .dd-chart-key")).not.toBeNull();
			expect(picture?.querySelector(".dd-chart-key")).toBeNull();
			const names = [...drawn.host.querySelectorAll(".dd-chart-key li")];
			expect(names.map((li) => li.textContent)).toEqual(["high", "Other"]);
		},
	);

	it("give a row of bars side by side the room its bars need: ten in a row of 34 pixels were hairlines", () => {
		// Parts that do not add up stand side by side. Each keeps about six pixels, with two between.
		const names = Array.from({ length: 10 }, (_x, i) => `Plan ${i + 1}`);
		const answer: TileAnswer = {
			...segmented,
			rows: ["open", "done", "late"].flatMap((status) =>
				names.map((name, i) => [status, name, i + 1]),
			),
		};
		drawn = draw(BarTile, { answer, fit: true });
		const { picture } = parts(drawn.host);
		// 4 above, three rows of 100 for ten bars each, the axis's 30.
		expect(lyingHeight(3, 10)).toBe(334);
		expect(picture?.style.height).toBe("334px");
		// Up to three side by side fit the row every chart of rows has; stacked, one bar a row.
		expect([lyingHeight(3, 1), lyingHeight(3, 3), lyingHeight(3, 4)]).toEqual([136, 136, 154]);
	});

	it("keep every row's room when a split's names wrap to many lines: ten long names took all of it", () => {
		// Three categories split ten ways. The legend inside a picture of 160 pixels wrapped to
		// 163 on a phone, and Recharts drew no bar and no category at all.
		const names = Array.from({ length: 10 }, (_x, i) => `A long name of a plan, number ${i + 1}`);
		const answer: TileAnswer = {
			...stacked,
			rows: ["open", "done", "late"].flatMap((status) =>
				names.map((name, i) => [status, name, i + 1]),
			),
		};
		drawn = draw(BarTile, { answer, fit: true });
		const { root, picture } = parts(drawn.host);
		expect(picture?.style.height).toBe(`${lyingHeight(3)}px`);
		expect(root?.querySelectorAll(".dd-chart-key li")).toHaveLength(10);
		expect(picture?.querySelector(".recharts-legend-wrapper")).toBeNull();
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

	it("keep their legend in the picture, which is all the box there is", () => {
		drawn = draw(BarTile, { answer: stacked });
		expect(drawn.host.querySelector(".dd-chart-key")).toBeNull();
	});
});

describe("a row of bars lying down", () => {
	it("is as tall as the charts kit draws one, read from that kit and not written down again", () => {
		expect(lyingHeight(8) - lyingHeight(7)).toBe(ROW_SIZES.most);
	});
});
