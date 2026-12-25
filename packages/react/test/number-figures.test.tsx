import type { TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ENGLISH, NumberTile } from "../src/index";

afterEach(cleanup);

// Which of an answer's values a number tile shows large, and the second, smaller figure a
// widget may put under it.

const answer = {
	columns: [
		{ id: "m1", role: "measure", label: "Sessions", type: "int" },
		{ id: "c1", role: "calc", label: "Save rate", type: "decimal", format: "percent" },
		{ id: "m2", role: "measure", label: "Boosted revenue", type: "decimal", unit: "USD" },
	],
	rows: [[{ t: "int", v: "5838" }, 29.86, { t: "decimal", v: "132137.75" }]],
} as unknown as TileAnswer;

/** The same answer with a change beside it: sessions against the period before. */
const changed = {
	columns: [
		...answer.columns,
		{ id: "c2", role: "calc", label: "Change", type: "decimal", format: "percent", signed: true },
	],
	rows: [[...(answer.rows[0] ?? []), 4.5]],
} as unknown as TileAnswer;

/** The same answer with the plan it is of as a group before it. */
const grouped = {
	columns: [{ id: "d1", role: "dimension", label: "Plan", type: "string" }, ...answer.columns],
	rows: [["Pro", ...(answer.rows[0] ?? [])]],
} as unknown as TileAnswer;

/** A query that names its entries itself: the answer still names them by place. */
const OWN_IDS = {
	main: {
		source: "sessions",
		measures: [
			{ id: "n", measure: "count" },
			{ id: "boost", measure: "boosted" },
		],
		calc: [{ id: "rate", formula: { lit: 1 } }],
	},
} as never;

/** The tile's large number and its second figure, as read, for a widget's display options. */
function figures(display: Record<string, unknown>, given = answer, queries = {}) {
	const { container } = render(
		<NumberTile
			answer={given}
			widget={{ kind: "number", title: "Sessions", queries, display }}
			locale="en-US"
			messages={ENGLISH}
		/>,
	);
	return [
		container.querySelector(".dd-number-whole")?.textContent,
		container.querySelector(".dd-number-secondary")?.textContent,
	];
}

/** One amount, as a number tile draws it for a widget's display options. */
function amount(display: Record<string, unknown>) {
	const { container } = render(
		<NumberTile
			answer={
				{
					columns: [{ id: "boost", label: "Boosted revenue", type: "decimal", unit: "USD" }],
					rows: [[{ t: "decimal", v: "1487340.03" }]],
				} as unknown as TileAnswer
			}
			widget={{ kind: "number", title: "Boosted revenue", queries: {}, display }}
			locale="en-US"
			messages={ENGLISH}
			drill={
				{
					props: (_row: unknown, _entry: unknown, written: string) => ({
						"aria-label": `${written}. Open what is behind it.`,
					}),
				} as never
			}
		/>,
	);
	const value = container.querySelector<HTMLElement>(".dd-number-value");
	return [
		value?.querySelector(".dd-number-whole")?.textContent,
		value?.getAttribute("title"),
		value?.getAttribute("aria-label"),
		value?.style.getPropertyValue("--dd-chars"),
	];
}

it("sets a large amount in whole units, keeps it in full as its title, and names it as it is seen", () => {
	expect(amount({})).toEqual([
		"$1,487,340",
		"$1,487,340.03",
		"Boosted revenue $1,487,340. Open what is behind it.",
		// Its length, which the theme sizes it by so it fits its tile.
		"10",
	]);
});

it("writes a large amount in full where the widget asks for it", () => {
	expect(amount({ full: true })).toEqual([
		"$1,487,340.03",
		"$1,487,340.03",
		"Boosted revenue $1,487,340.03. Open what is behind it.",
		"13",
	]);
});

/** The same answer beside the period before, when there were 5,000 sessions. */
const compared = {
	...answer,
	compare: { rows: [[{ t: "int", v: "5000" }, 31, { t: "decimal", v: "120000.00" }]] },
} as unknown as TileAnswer;

/**
 * Sessions beside a calc that is only their value in the period before. Its column is no change
 * (`signed`): it is a value, read as the measure is.
 */
const beside = {
	columns: [
		{ id: "m1", role: "measure", label: "Sessions", type: "int" },
		{ id: "c1", role: "calc", label: "Sessions before", type: "decimal" },
	],
	rows: [
		[
			{ t: "int", v: "5838" },
			{ t: "decimal", v: "5000" },
		],
	],
} as unknown as TileAnswer;
const BESIDE = {
	main: {
		source: "sessions",
		measures: [{ id: "n", measure: "count" }],
		calc: [{ id: "was", formula: { ref: "n", of: "previous" } }],
	},
} as never;

/** The classes of what a number tile draws, in the order it draws them. */
const drawn = () => [...document.querySelectorAll(".dd-number > *")].map((part) => part.className);

/** Every change the tile writes. */
const changes = () =>
	[...document.querySelectorAll(".dd-number-change")].map((change) => change.textContent);

describe("a number tile", () => {
	it("shows a calc large when its query has one and its widget names nothing, with no second figure", () => {
		expect(figures({})).toEqual(["29.86%", undefined]);
	});

	it("shows the entry its widget names large, and a second one under it beside its label", () => {
		expect(figures({ value: "m1", secondary: "c1" })).toEqual(["5,838", "29.86% Save rate"]);
		cleanup();
		expect(figures({ value: "m2", secondary: "m1" })).toEqual(["$132,138", "5,838 Sessions"]);
	});

	it("shows no second figure for an entry the answer lacks, or for the number itself", () => {
		expect(figures({ value: "m1", secondary: "gone" })).toEqual(["5,838", undefined]);
		cleanup();
		expect(figures({ value: "m1", secondary: "m1" })).toEqual(["5,838", undefined]);
	});

	it("keeps its measure large when its widget names the query's one calc as the second figure", () => {
		expect(figures({ secondary: "c1" })).toEqual(["5,838", "29.86% Save rate"]);
	});

	it("reads an entry named as the widget's query names it, as well as by its place in the answer", () => {
		expect(figures({ value: "n", secondary: "rate" }, answer, OWN_IDS)).toEqual([
			"5,838",
			"29.86% Save rate",
		]);
		cleanup();
		expect(figures({ value: "boost", secondary: "n" }, answer, OWN_IDS)).toEqual([
			"$132,138",
			"5,838 Sessions",
		]);
	});

	it("writes a change once: not again as the second figure, and not under itself when shown large", () => {
		expect(figures({ value: "m1", secondary: "c2" }, changed)).toEqual(["5,838", undefined]);
		expect(changes()).toEqual(["+4.5%"]);
		cleanup();
		expect(figures({ value: "c2" }, changed)).toEqual(["+4.5%", undefined]);
		expect(changes()).toEqual([]);
	});

	it("keeps its measure large beside the period before's value, which is a figure and no change", () => {
		// The number is the period asked for: never the period before's, unless the widget names it.
		expect(figures({}, beside, BESIDE)).toEqual(["5,838", undefined]);
		expect(changes()).toEqual([]);
		cleanup();
		expect(figures({ secondary: "was" }, beside, BESIDE)).toEqual([
			"5,838",
			"5,000 Sessions before",
		]);
		expect(changes()).toEqual([]);
		cleanup();
		expect(figures({ value: "was" }, beside, BESIDE)).toEqual(["5,000", undefined]);
	});

	it("passes over a name that reaches a group: only a value is a figure", () => {
		expect(figures({ value: "d1", secondary: "d1" }, grouped)).toEqual(["29.86%", undefined]);
	});

	it("writes the period before under the number it is of, over the second figure", () => {
		figures({ value: "m1", secondary: "c1" }, compared);
		expect(drawn()).toEqual(["dd-number-value", "dd-number-before", "dd-number-secondary"]);
		expect(document.querySelector(".dd-number-before")?.textContent).toBe("↑ up 16.76% from 5,000");
	});

	it("falls back to its own choice when the entry named to show large is not in the answer", () => {
		expect(figures({ value: "gone", secondary: "m1" })).toEqual(["29.86%", "5,838 Sessions"]);
	});
});

it("opens the rows behind the second figure as it opens the large number's, each by its own entry", () => {
	const opened: unknown[] = [];
	const { container } = render(
		<NumberTile
			answer={answer}
			widget={{
				kind: "number",
				title: "Sessions",
				queries: {},
				display: { value: "m1", secondary: "m2" },
			}}
			locale="en-US"
			messages={ENGLISH}
			drill={
				{
					props: (_row: unknown, entry: string, written: string) => ({
						"data-drill": "",
						"aria-label": written,
						onClick: () => {
							opened.push(entry);
						},
					}),
				} as never
			}
		/>,
	);
	const second = container.querySelector<HTMLElement>(".dd-number-secondary-value");
	// Named by what it is a figure of and as it is written, as the large number is.
	expect(second?.getAttribute("aria-label")).toMatch(/^Boosted revenue \$132,137\.75/u);
	second?.click();
	container.querySelector<HTMLElement>(".dd-number-value")?.click();
	expect(opened).toEqual(["m2", "m1"]);
});
