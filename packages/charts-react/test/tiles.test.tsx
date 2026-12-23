import { PALETTE } from "@derive-to/dashboards-charts";
import { ENGLISH, formatBucket } from "@derive-to/dashboards-react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
	AreaTile,
	BarTile,
	CHARTS_RENDERERS,
	FunnelTile,
	HeatmapTile,
	LineTile,
	MultiplesTile,
} from "../src/index";
import { answer, DONE, STATUS, sealedProps, TASKS, tileProps, time, WEEK } from "./answer-parts";
import {
	byStatus,
	byStatusAndPriority,
	exactByStatus,
	exactSplit,
	exactWeekly,
	manyStatuses,
	tokyoDaily,
	weekly,
	weeklyByStatus,
	weeklyTasksAndHours,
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
	container.querySelectorAll('.dd-chart-picture [data-part="bar"]').length;
const texts = (selector: string) =>
	[...screen.getByRole("table").querySelectorAll(selector)].map((cell) => cell.textContent);
/** The table's row names, its column names, and its value cells. */
const rowNames = () => texts("tbody th").map((name) => name?.replaceAll(/\s/gu, " "));
const columnNames = () => texts("thead th");
const cells = () => texts("tbody td");
const said = (container: HTMLElement) => `${summary() ?? ""} ${picture(container)}`;
const picture = (container: HTMLElement) =>
	container.querySelector(".dd-chart-picture svg")?.textContent ?? "";
const note = (container: HTMLElement) => container.querySelector(".dd-chart-note")?.textContent;
const tip = (container: HTMLElement) => container.querySelector(".dd-c-tip")?.textContent;
const keys = (...names: string[]) => {
	for (const key of names) fireEvent.keyDown(group(), { key });
};
const BIG = "12,345,678,901,234,567.89";
/** Three counts of one source with no field to group by: the steps of a funnel. */
const steps = answer(
	[
		{ ...TASKS, label: "Started" },
		{ ...TASKS, id: "m2", label: "Saw an offer" },
		{ ...TASKS, id: "m3", label: "Saved" },
	],
	[[100, 60, 25]],
);
/** What the chart is described by. */
const description = () =>
	document.querySelector(`[id="${String(group().getAttribute("aria-describedby"))}"]`)?.textContent;

describe("the tiles", () => {
	it.each([
		["bar", BarTile, /^Column chart/u, 2],
		["line", LineTile, /^Line chart/u, 0],
	] as const)("over time, a %s tile draws its own kind of chart", (kind, Kind, called, count) => {
		const { container } = render(<Kind {...tileProps(weekly, kind)} />);
		expect(summary()).toMatch(called);
		expect(bars(container)).toBe(count);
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

	it("open the row behind the value of each series a click or the keyboard chooses", () => {
		const drill = fakeDrill();
		render(<LineTile {...tileProps(weeklyByStatus, "line", drill)} />);
		keys("ArrowRight", "Enter", "ArrowDown", "Enter");
		expect(drill.opened).toEqual([
			[0, "m1"],
			[1, "m1"],
		]);
	});

	it("offer nothing on a row the server sealed closed", () => {
		const props = sealedProps(byStatus, "bar", 1);
		const { container } = render(<BarTile {...props} />);
		keys("ArrowDown", "Enter");
		expect(rowNames()[0]).toBe("done");
		expect(tip(container)).not.toContain(ENGLISH.drillHint);
		expect(group().querySelector("[aria-live]")?.textContent).toBe(
			"done. Tasks 9 Nothing to open here.",
		);
		expect(group().dataset.opens).toBe("false");
		expect(props.drill.opened).toEqual([]);
	});

	it("heads a heatmap's table as its picture is headed: the field down in the corner, the field across over its columns", () => {
		// The picture wrote "Status" over the rows' names and "Priority" over the columns'; the
		// table read by a screen reader had the measure in its corner as a plain cell, and no word
		// for the columns at all.
		render(<HeatmapTile {...tileProps(byStatusAndPriority, "heatmap")} />);
		const head = [...screen.getByRole("table").querySelectorAll("thead tr")].map((row) =>
			[...row.children].map((cell) => ({
				tag: cell.tagName,
				scope: cell.getAttribute("scope"),
				span: cell.getAttribute("colspan"),
				text: cell.textContent,
			})),
		);
		expect(head).toEqual([
			[
				{ tag: "TD", scope: null, span: null, text: "" },
				{ tag: "TH", scope: "colgroup", span: "2", text: "Priority" },
			],
			[
				{ tag: "TH", scope: "col", span: null, text: "Status" },
				{ tag: "TH", scope: "col", span: null, text: "high" },
				{ tag: "TH", scope: "col", span: null, text: "low" },
			],
		]);
	});

	it.each([
		["a bar tile's bars", BarTile, "bar", weekly, "bar", 2],
		["a line tile's lines", LineTile, "line", weekly, "line", 2],
		["a line tile's bars by category", LineTile, "line", byStatus, "bar", 4],
		["a heatmap tile's cells", HeatmapTile, "heatmap", byStatusAndPriority, "heatmap", 6],
		["a funnel tile's steps", FunnelTile, "funnel", steps, "funnel", 3],
		["an area tile's bands", AreaTile, "area", weeklyByStatus, "area", 2],
		["a multiples tile's panels", MultiplesTile, "multiples", weeklyByStatus, "multiples", 2],
	] as const)("caption %s by the chart drawn", (_case, Kind, kind, of, drew, points) => {
		render(<Kind {...tileProps(of, kind)} />);
		expect(screen.getByRole("table").querySelector("caption")?.textContent).toBe(
			ENGLISH.chartTable({ title: "Tasks", kind: drew, points }),
		);
		expect(screen.getByRole("table").hasAttribute("aria-label")).toBe(false);
	});

	it("show a mark can be opened, and say so to a screen reader as the chart names the value, each in the dashboards' own words", () => {
		const { container } = render(<BarTile {...tileProps(byStatus, "bar", fakeDrill())} />);
		keys("ArrowDown");
		expect(tip(container)).toContain(ENGLISH.drillHint);
		expect(group().querySelector("[aria-live]")?.textContent).toBe(
			`done. ${ENGLISH.drillMark("Tasks 9")}`,
		);
		expect(description()).toBe(ENGLISH.chartPoints);
		expect(group().dataset.drillable).toBe("true");
	});
});

describe("time", () => {
	it("is named as every other tile names it", () => {
		render(<BarTile {...tileProps(weekly, "bar")} />);
		expect(rowNames()).toEqual([
			ENGLISH.drillWeekOf(formatBucket("2026-11-09", "week", "en-US")),
			`${ENGLISH.drillWeekOf(formatBucket("2026-11-16", "week", "en-US"))} (${ENGLISH.soFar})`,
		]);
	});
});

describe("a day east of UTC", () => {
	it("is named by its own date, not the day its first instant falls on in UTC", () => {
		const { container } = render(<LineTile {...tileProps(tokyoDaily, "line")} />);
		expect(rowNames()).toEqual(["Nov 9", "Nov 10"]);
		expect(summary()).toContain("Nov 9");
		expect(said(container)).not.toContain("Nov 8");
		expect(picture(container)).toContain("Nov 9");
	});
});

describe("a line tile", () => {
	it("names a point with no time bucket under the chart, in the dashboards' word, and stays a line", () => {
		const { container } = render(<LineTile {...tileProps(weeklyWithNoWeek, "line")} />);
		expect(summary()).toMatch(/^Line chart/u);
		expect(rowNames()).toEqual(["Week of Nov 9", "Week of Nov 16 (so far)"]);
		expect(note(container)).toBe(ENGLISH.notDrawn([ENGLISH.drillNone("Week")]));
	});
});

describe("a tile of a kind other than bar", () => {
	it.each(["line", "area", "multiples"] as const)(
		"with no time axis draws bars in the answer's own order, not ranked: %s",
		(kind) => {
			const Tile = CHARTS_RENDERERS[kind];
			render(<Tile {...tileProps(byStatus, kind)} />);
			expect(summary()).toMatch(/^Bar chart/u);
			expect(rowNames()).toEqual(["open", "done", "blocked", "Other"]);
		},
	);
});

/** Tasks and hours per week with every hour missing: a series with no value at all. */
const noHours = {
	...weeklyTasksAndHours,
	rows: weeklyTasksAndHours.rows.map(([week = null, tasks = null]) => [week, tasks, null]),
};

/** Tasks by status with every count missing: nothing to draw. */
const blank = { ...byStatus, rows: byStatus.rows.map(([status = null]) => [status, null]) };

/** Tasks by a day that is a time with no grain: a dimension, with no time axis. */
const { grain: _grain, ...DAY } = WEEK;
const ungrouped = answer(
	[{ ...DAY, role: "dimension" }, TASKS],
	[
		["2026-11-09", 5],
		["2026-11-16", 12],
	],
);

describe("a tile's table", () => {
	it("has a column for every series, one with no value too, filled with the dashboards' word", () => {
		render(<LineTile {...tileProps(noHours, "line")} />);
		expect(columnNames()).toEqual(["Tasks", "Hours"]);
		expect(cells()).toEqual(["4", ENGLISH.noValue, "6", ENGLISH.noValue]);
	});
});

describe("a tile with nothing to draw", () => {
	it("says there is no data, as the dashboards say it, and draws no chart", () => {
		const { container } = render(<BarTile {...tileProps(blank, "bar")} />);
		expect(container.querySelector(".dd-tile-state")?.textContent).toBe(ENGLISH.noData);
		expect(screen.queryByRole("group")).toBeNull();
	});

	// A query that fills the periods it has no rows for (`fill: "zero"`) answers an account with
	// no data with a zero for every week: a line along zero, on an axis from 0 to 1.
	it.each([
		["a line", LineTile, "line"],
		["an area", AreaTile, "area"],
		["columns", BarTile, "bar"],
	] as const)(
		"says so for %s over time whose every week is a zero of a count",
		(_name, Tile, kind) => {
			const zeros = answer(
				[WEEK, TASKS],
				[
					["2026-11-09", 0],
					["2026-11-16", 0],
				],
				{ time: weekly.time },
			);
			const { container } = render(<Tile {...tileProps(zeros, kind)} />);
			expect(container.querySelector(".dd-tile-state")?.textContent).toBe(ENGLISH.noData);
			expect(screen.queryByRole("group")).toBeNull();
		},
	);

	it("still draws a rate of zero every week: its weeks had rows, and none of them counted", () => {
		const none = answer(
			[WEEK, DONE],
			[
				["2026-11-09", 0],
				["2026-11-16", 0],
			],
			{ time: weekly.time },
		);
		const { container } = render(<LineTile {...tileProps(none, "line")} />);
		expect(container.querySelector(".dd-tile-state")).toBeNull();
		expect(screen.getByRole("group")).toBeTruthy();
	});

	it("still draws a count with a zero among its weeks", () => {
		const some = answer(
			[WEEK, TASKS],
			[
				["2026-11-09", 0],
				["2026-11-16", 3],
			],
			{ time: weekly.time },
		);
		render(<LineTile {...tileProps(some, "line")} />);
		expect(screen.getByRole("group")).toBeTruthy();
	});
});

describe("a bar tile by a time with no grain", () => {
	it("keeps the answer's time order, as the Recharts bar tile does, and does not rank", () => {
		render(<BarTile {...tileProps(ungrouped, "bar")} />);
		expect(cells()).toEqual(["5", "12"]);
	});
});

describe("a stack over time of more series than the palette has colours", () => {
	const names = Array.from({ length: PALETTE + 3 }, (_, i) => `status ${String(i)}`);
	const many = answer(
		[WEEK, STATUS, TASKS],
		time.buckets.flatMap(({ label }) => names.map((name, i) => [label, name, 20 - i])),
		{ time },
	);

	it.each([
		["columns", BarTile, "bar"],
		["an area", AreaTile, "area"],
	] as const)("names the smallest under %s, or draws them where asked", (_name, Tile, kind) => {
		const { container, rerender } = render(<Tile {...tileProps(many, kind)} />);
		expect(container.querySelector(".dd-chart-note")?.textContent).toContain(names.at(-1));
		rerender(<Tile {...tileProps(many, kind)} everySeries />);
		expect(container.querySelector(".dd-chart-note")).toBeNull();
		expect(columnNames()).toEqual(names);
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

	it("paint bars in the widget's own colour for their series, by its label, as other tiles do", () => {
		const widget = {
			kind: "bar",
			title: "Tasks",
			queries: {},
			display: { colors: { Tasks: "#00aa00", done: "#aa0000" } },
		};
		const { container } = render(
			<BarTile {...tileProps(byStatus, "bar", undefined, { widget })} />,
		);
		const fills = [...container.querySelectorAll('.dd-chart-picture [data-part="bar"]')].map(
			(bar) => bar.getAttribute("fill"),
		);
		expect(fills).toEqual(["#00aa00", "#00aa00", "var(--dd-other)"]);
	});
});

describe("an exact value", () => {
	it("reads with every digit on a ranked bar, in its tooltip and in the table", () => {
		const { container } = render(<BarTile {...tileProps(exactByStatus, "bar")} />);
		keys("ArrowDown");
		expect(picture(container)).toContain(BIG);
		expect(tip(container)).toContain(BIG);
		expect(cells()).toContain(BIG);
	});

	it("reads with every digit as the sum of a split, in the picture, its tooltip and the table", () => {
		const { container } = render(<BarTile {...tileProps(exactSplit, "bar")} />);
		keys("ArrowDown");
		const sum = "12,345,678,901,234,567.9";
		expect(
			[summary(), picture(container), tip(container), cells()].map((text) => text?.includes(sum)),
		).toEqual([true, true, true, true]);
	});

	it("reads with every digit over time", () => {
		render(<LineTile {...tileProps(exactWeekly, "line")} />);
		expect(cells()).toContain(BIG);
	});
});
