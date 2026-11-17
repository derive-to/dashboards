import { ENGLISH } from "@derive-to/dashboards-react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { BarTile, LineTile } from "../src/index";
import {
	byStatus,
	byStatusAndPriority,
	doneByStatusAndPriority,
	exactByStatus,
	exactWeekly,
	manyStatuses,
	tasksAndHoursByStatus,
	tileProps,
	tokyoDaily,
	weekly,
	weeklyTwoUnits,
	weeklyWithNoWeek,
} from "./answers";
import { fakeDrill, stubResizeObserver } from "./stubs";

beforeAll(() => {
	stubResizeObserver(480, 240);
});
afterEach(cleanup);

const group = () => screen.getByRole("group");
const summary = () => group().getAttribute("aria-label");
const bars = (container: HTMLElement) =>
	container.querySelectorAll('.dd-c-picture [data-part="bar"]').length;
const texts = (selector: string) =>
	[...screen.getByRole("table").querySelectorAll(selector)].map((cell) => cell.textContent);
/** The table's row names, its column names, and its value cells. */
const rowNames = () => texts("tbody th").map((name) => name?.replaceAll(/\s/gu, " "));
const columnNames = () => texts("thead th");
const cells = () => texts("tbody td");
const said = (container: HTMLElement) => `${summary() ?? ""} ${picture(container)}`;
const picture = (container: HTMLElement) =>
	container.querySelector(".dd-c-picture svg")?.textContent ?? "";
const note = (container: HTMLElement) => container.querySelector(".dd-chart-note")?.textContent;
const tip = (container: HTMLElement) => container.querySelector(".dd-c-tip")?.textContent;
const keys = (...names: string[]) => {
	for (const key of names) fireEvent.keyDown(group(), { key });
};
const BIG = "12,345,678,901,234,567.89";

describe("the tiles", () => {
	it("draw columns for bars over time, and lines for a line over time", () => {
		const { container } = render(<BarTile {...tileProps(weekly, "bar")} />);
		expect(summary()).toMatch(/^Column chart/u);
		expect(bars(container)).toBe(2);
		cleanup();
		render(<LineTile {...tileProps(weekly, "line")} />);
		expect(summary()).toMatch(/^Line chart/u);
	});

	it("draw ranked bars by category, the largest first", () => {
		render(<BarTile {...tileProps(byStatus, "bar")} />);
		expect(summary()).toMatch(/^Bar chart/u);
		expect(rowNames()).toEqual(["done", "open", "blocked", "Other"]);
	});

	it("open the row behind the bar the keyboard selects", () => {
		const drill = fakeDrill();
		render(<BarTile {...tileProps(byStatus, "bar", drill)} />);
		keys("ArrowDown", "Enter", "End", " ");
		expect(drill.opened).toEqual([
			[1, "m1"],
			[3, "m1"],
		]);
	});
});

describe("a day east of UTC", () => {
	it("is named by its own date, not the day its first instant falls on in UTC", () => {
		const { container } = render(<LineTile {...tileProps(tokyoDaily, "line")} />);
		expect(rowNames()).toEqual(["Mon, Nov 9, 2026", "Tue, Nov 10, 2026"]);
		expect(summary()).toContain("Nov 9");
		expect(said(container)).not.toContain("Nov 8");
		expect(picture(container)).toContain("Nov 9");
	});
});

describe("what a tile does not draw", () => {
	it("is a second unit on a line tile, named under the chart", () => {
		const { container } = render(<LineTile {...tileProps(weeklyTwoUnits, "line")} />);
		expect(columnNames()).toEqual(["Tasks"]);
		expect(note(container)).toBe(ENGLISH.notDrawn(["Revenue"]));
	});

	it("is nothing when everything is drawn", () => {
		const { container } = render(<LineTile {...tileProps(weekly, "line")} />);
		expect(note(container)).toBeUndefined();
	});

	it("is a split that adds up, drawn whole: each bar the sum of its parts", () => {
		const { container } = render(<BarTile {...tileProps(byStatusAndPriority, "bar")} />);
		expect(rowNames()).toEqual(["open", "done", "blocked"]);
		expect(cells()).toEqual(["6", "5", ""]);
		expect(note(container)).toBe(ENGLISH.notDrawn(["high", "low"]));
	});

	it("is the rest of a split that does not add up, its first part named as itself", () => {
		const { container } = render(<BarTile {...tileProps(doneByStatusAndPriority, "bar")} />);
		keys("ArrowDown");
		expect(tip(container)).toContain("high");
		expect(columnNames()).toEqual(["high"]);
		expect(note(container)).toBe(ENGLISH.notDrawn(["low"]));
	});

	it("is every measure after the first, by category", () => {
		const { container } = render(<BarTile {...tileProps(tasksAndHoursByStatus, "bar")} />);
		expect(columnNames()).toEqual(["Tasks"]);
		expect(note(container)).toBe(ENGLISH.notDrawn(["Hours"]));
	});
});

describe("a line tile", () => {
	it("leaves out a point with no time bucket and stays a line", () => {
		render(<LineTile {...tileProps(weeklyWithNoWeek, "line")} />);
		expect(summary()).toMatch(/^Line chart/u);
		expect(rowNames()).toEqual(["Nov 9 – 15, 2026", "Nov 16 – 22, 2026 (so far)"]);
	});

	it("with no time axis draws bars in the answer's own order, not ranked", () => {
		render(<LineTile {...tileProps(byStatus, "line")} />);
		expect(summary()).toMatch(/^Bar chart/u);
		expect(rowNames()).toEqual(["open", "done", "blocked", "Other"]);
	});
});

describe("a tile's words and colours", () => {
	it("say what the chart says in the dashboards' own words", () => {
		const messages = { ...ENGLISH, moreRows: (n: number) => `+${String(n)} weitere` };
		const { container } = render(
			<BarTile {...tileProps(manyStatuses, "bar", undefined, { messages })} />,
		);
		expect(picture(container)).toContain("weitere");
	});

	it("paint a category's bar in the widget's own colour for it", () => {
		const widget = {
			kind: "bar",
			title: "Tasks",
			queries: {},
			display: { colors: { done: "#00aa00" } },
		};
		const { container } = render(
			<BarTile {...tileProps(byStatus, "bar", undefined, { widget })} />,
		);
		const done = container.querySelector('.dd-c-picture [data-part="bar"]');
		expect(done?.getAttribute("fill")).toBe("#00aa00");
	});
});

describe("an exact value", () => {
	it("reads with every digit in a ranked bar's tooltip and the table", () => {
		const { container } = render(<BarTile {...tileProps(exactByStatus, "bar")} />);
		keys("ArrowDown");
		expect(tip(container)).toContain(BIG);
		expect(cells()).toContain(BIG);
	});

	it("reads with every digit over time", () => {
		render(<LineTile {...tileProps(exactWeekly, "line")} />);
		expect(cells()).toContain(BIG);
	});
});
