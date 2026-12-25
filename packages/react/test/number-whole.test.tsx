import type { DrillState, ResultCell, ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { tileDrill } from "../src/drill/props";
import { ENGLISH, headlineColumn, NumberTile, type TileRendererProps } from "../src/index";
import { receipt } from "./fake";
import { rule, theme } from "./stylesheet";

afterEach(cleanup);

// A number over time (`time: { grain, whole: true }`): the tile reads every figure from the
// answer's whole, never from a bucket, and may hold a small trend of its buckets beside it.

const int = (v: string): ResultCell => ({ t: "int", v });
const decimal = (v: string): ResultCell => ({ t: "decimal", v });

const WEEK: ResultColumn = {
	id: "t",
	role: "time",
	label: "Week",
	type: "time",
	member: "task.createdAt",
	grain: "week",
};
const TASKS: ResultColumn = { id: "m1", role: "measure", label: "Tasks", type: "int" };
const REVENUE: ResultColumn = {
	id: "m2",
	role: "measure",
	label: "Revenue",
	type: "decimal",
	unit: "USD",
};
const CHANGE: ResultColumn = {
	id: "c1",
	role: "calc",
	label: "Change",
	type: "decimal",
	format: "percent",
	signed: true,
};

const BUCKETS = [
	{ label: "2026-10-26", from: "2026-10-26T00:00:00Z", to: "2026-11-02T00:00:00Z" },
	{ label: "2026-11-02", from: "2026-11-02T00:00:00Z", to: "2026-11-09T00:00:00Z" },
];

/**
 * Tasks and revenue by week, and over the whole range: the whole is neither the first week
 * (1,200) nor the sum of the weeks as written (1,202), as it would not be for a distinct count.
 */
const WEEKLY = {
	widgetId: "tasks",
	columns: [WEEK, TASKS, REVENUE, CHANGE],
	rows: [
		["2026-10-26", int("1200"), decimal("10"), 0.5],
		["2026-11-02", int("2"), decimal("5"), 0.75],
	],
	time: { grain: "week", buckets: BUCKETS },
	whole: { rows: [[int("4301"), decimal("1487340.03"), 0.25]] },
	compare: {
		rows: [["2026-10-12", int("9"), decimal("1"), 0.1]],
		range: { from: "2026-10-11T00:00:00Z", to: "2026-10-22T00:00:00Z" },
		whole: { rows: [[int("3000"), decimal("1000"), 0.2]] },
	},
	status: "complete",
	receipt: { ...receipt, range: { from: "2026-11-01T00:00:00Z", to: "2026-11-12T00:00:00Z" } },
	drill: {
		execution: "exec",
		answer: "weeks",
		previous: { answer: "weeksBefore" },
		whole: { answer: "whole" },
		previousWhole: { answer: "wholeBefore" },
	},
} as unknown as TileAnswer;

/** The same answer as a server without `whole` gives it. */
const { whole: _whole, ...PLAIN } = WEEKLY;

/** What a test reads must be there. */
function must<T>(value: T | null | undefined): T {
	if (value === undefined || value === null) throw new Error("Expected a value.");
	return value;
}

function draw(
	answer: TileAnswer,
	more: {
		display?: Record<string, unknown>;
		course?: ReactNode;
		drill?: NonNullable<TileRendererProps["drill"]>;
	} = {},
) {
	const { display, ...rest } = more;
	const { container } = render(
		<NumberTile
			answer={answer}
			widget={{ kind: "number", title: "Tasks", queries: {}, ...(display ? { display } : {}) }}
			locale="en-US"
			messages={ENGLISH}
			{...rest}
		/>,
	);
	const text = (selector: string) => container.querySelector(selector)?.textContent;
	return { container, text };
}

describe("a number over time", () => {
	it("shows its whole large, not its first week and not the weeks added up", () => {
		const { text } = draw(WEEKLY);
		expect(text(".dd-number-whole")).toBe("4,301");
	});

	it("writes the whole in full and compact too", () => {
		const { container, text } = draw(WEEKLY, { display: { value: "m2" } });
		expect(text(".dd-number-whole")).toBe("$1,487,340");
		expect(text(".dd-number-full")).toBe("$1,487,340.03");
		// Read once, as the headline's description, not again as text of its own.
		expect(container.querySelector(".dd-number-full")?.getAttribute("aria-hidden")).toBe("true");
		expect(text(".dd-number-compact")).toBe("$1.49M");
		expect(container.querySelector(".dd-number-value")?.getAttribute("title")).toBe(
			"$1,487,340.03",
		);
	});

	it("reads its second figure and its change from the whole", () => {
		const { text } = draw(WEEKLY, { display: { secondary: "m2" } });
		expect(text(".dd-number-secondary")).toBe("$1,487,340.03 Revenue");
		expect(text(".dd-number-change")).toBe("+0.25%");
	});

	it("reads the period before from the comparison's whole", () => {
		const { text } = draw(WEEKLY);
		expect(text(".dd-number-before")).toBe("↑ up 43.37% from 3,000");
	});

	it("draws no line under it when the comparison's whole has no rows", () => {
		const empty = {
			...WEEKLY,
			compare: { ...WEEKLY.compare, whole: { rows: [] } },
		} as unknown as TileAnswer;
		const { container } = draw(empty);
		expect(container.querySelector(".dd-number-before")).toBeNull();
	});

	it("reads its first row, as before, from an answer with no whole", () => {
		const { text } = draw(PLAIN, { display: { secondary: "m2" } });
		expect(text(".dd-number-whole")).toBe("1,200");
		expect(text(".dd-number-secondary")).toBe("$10 Revenue");
		// A hundredfold and more is said as the amount, as under any headline.
		expect(text(".dd-number-before")).toBe("↑ up 1,191 from 9");
	});
});

describe("a number tile's course", () => {
	it("sits beside the number alone, and the lines under the number keep the tile's whole width", () => {
		const { container } = draw(WEEKLY, { course: <svg data-trend="" /> });
		const tile = must(container.querySelector<HTMLElement>(".dd-number"));
		expect(tile.dataset["course"]).toBe("true");
		const head = must(tile.firstElementChild);
		expect(head.className).toBe("dd-number-head");
		expect([...head.children].map((child) => child.className)).toEqual([
			"dd-number-lead",
			"dd-number-course",
		]);
		expect(head.querySelector(".dd-number-lead > .dd-number-value")).not.toBeNull();
		expect(head.querySelector(".dd-number-course > svg[data-trend]")).not.toBeNull();
		// How it moved is under both, a child of the tile: beside the course it wrapped to two lines.
		expect(tile.querySelector(":scope > .dd-number-before")).not.toBeNull();
		expect(head.querySelector(".dd-number-before")).toBeNull();
	});

	it("leaves the markup as it was when not given", () => {
		const { container } = draw(WEEKLY);
		const tile = must(container.querySelector<HTMLElement>(".dd-number"));
		expect(tile.dataset["course"]).toBeUndefined();
		expect(container.querySelector(".dd-number-head")).toBeNull();
		expect(container.querySelector(".dd-number-course")).toBeNull();
		expect(tile.firstElementChild?.className).toBe("dd-number-value");
	});

	it("is laid beside the number at its middle, under it in a narrow tile, and never squeezes the number", () => {
		expect(rule(".dd-number-head")).toContain("display: grid");
		expect(rule(".dd-number-head")).toContain("align-items: center");
		// The number is sized by its own box, so the course takes none of the room it reads.
		expect(rule(".dd-number-lead")).toContain("container-type: inline-size");
		expect(rule(".dd-number-course")).toContain("height: 44px");
		const narrow = theme
			.split("@container dd-number (max-width: 280px) {")
			.slice(1)
			.map((block) => block.slice(0, block.indexOf("\n\t}")));
		expect(narrow).toHaveLength(1);
		expect(narrow[0]).toContain(".dd-number-head");
		expect(narrow[0]).toContain("grid-template-columns: minmax(0, 1fr)");
	});

	it("keeps the line under a number from ending on a word alone", () => {
		expect(rule(".dd-number-before")).toContain("text-wrap: balance");
	});
});

const props = (answer: TileAnswer, display?: Record<string, unknown>): TileRendererProps => ({
	answer,
	widget: { kind: "number", title: "Tasks", queries: {}, ...(display ? { display } : {}) },
	messages: ENGLISH,
	locale: "en-US",
});

describe("headlineColumn", () => {
	it("names the column the tile shows large, by its place in the rows by bucket", () => {
		expect(headlineColumn(props(WEEKLY))).toEqual({ column: TASKS, index: 1 });
		expect(headlineColumn(props(WEEKLY, { value: "m2" }))).toEqual({ column: REVENUE, index: 2 });
	});

	it("is undefined with no whole, with no buckets, and with no value to show", () => {
		expect(headlineColumn(props(PLAIN))).toBeUndefined();
		const bare = {
			...WEEKLY,
			time: { grain: "week", buckets: [] },
			rows: [],
		} as unknown as TileAnswer;
		expect(headlineColumn(props(bare))).toBeUndefined();
		const named = {
			...WEEKLY,
			columns: [WEEK, { id: "d1", role: "dimension", label: "Status", type: "string" }],
			rows: [["2026-10-26", "open"]],
			whole: { rows: [["open"]] },
		} as unknown as TileAnswer;
		expect(headlineColumn(props(named))).toBeUndefined();
	});
});

describe("a number over time, drilled", () => {
	function drilled() {
		const opened: DrillState[] = [];
		const drill = tileDrill({
			answer: WEEKLY,
			format: { messages: ENGLISH, locale: "en-US" },
			origin: { kind: "dashboard", dashboardId: "work", widgetId: "tasks", picks: {} },
			onDrill: (state) => {
				opened.push(state);
			},
		});
		const { container } = draw(WEEKLY, drill === undefined ? {} : { drill });
		return { container, opened };
	}

	it("opens the whole's first row from its headline, named as before", () => {
		const { container, opened } = drilled();
		const headline = must(container.querySelector(".dd-number-value"));
		expect(headline.getAttribute("aria-label")).toBe("Tasks 4,301. Open what is behind it.");
		fireEvent.click(headline);
		expect(opened.map((s) => [s.execution, s.path, s.entry])).toEqual([
			["exec", ["whole#0"], "m1"],
		]);
	});

	it("opens the comparison's whole from the line under it", () => {
		const { container, opened } = drilled();
		fireEvent.click(must(container.querySelector(".dd-number-before")));
		expect(opened.map((s) => s.path)).toEqual([["wholeBefore#p0"]]);
	});

	it("still opens a row of the answer by bucket as it did", () => {
		const opened: DrillState[] = [];
		const drill = tileDrill({
			answer: WEEKLY,
			format: { messages: ENGLISH, locale: "en-US" },
			origin: { kind: "dashboard", dashboardId: "work", widgetId: "tasks", picks: {} },
			onDrill: (state) => {
				opened.push(state);
			},
		});
		drill?.open(WEEKLY.rows[1], "m1");
		drill?.open(WEEKLY.compare?.rows[0], "m1");
		expect(opened.map((s) => s.path)).toEqual([["weeks#1"], ["weeksBefore#p0"]]);
	});

	it("names a whole row by the whole's columns, which have no time column", () => {
		const drill = tileDrill({
			answer: WEEKLY,
			format: { messages: ENGLISH, locale: "en-US" },
			origin: { kind: "dashboard", dashboardId: "work", widgetId: "tasks", picks: {} },
			onDrill: () => {},
		});
		const row = must(WEEKLY.whole?.rows[0]);
		expect(drill?.props(row, "m2")?.["aria-label"]).toBe(
			"Revenue $1,487,340.03. Open what is behind it.",
		);
	});
});
