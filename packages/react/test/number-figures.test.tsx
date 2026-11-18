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

/** The tile's large number and its second figure, as read, for a widget's display options. */
function figures(display: Record<string, unknown>) {
	const { container } = render(
		<NumberTile
			answer={answer}
			widget={{ kind: "number", title: "Sessions", queries: {}, display }}
			locale="en-US"
			messages={ENGLISH}
		/>,
	);
	return [
		container.querySelector(".dd-number-value")?.textContent,
		container.querySelector(".dd-number-secondary")?.textContent,
	];
}

describe("a number tile", () => {
	it("shows a calc large when its query has one and its widget names nothing, with no second figure", () => {
		expect(figures({})).toEqual(["30%", undefined]);
	});

	it("shows the entry its widget names large, and a second one under it beside its label", () => {
		expect(figures({ value: "m1", secondary: "c1" })).toEqual(["5,838", "30% Save rate"]);
		cleanup();
		expect(figures({ value: "m2", secondary: "m1" })).toEqual(["$132,137.75", "5,838 Sessions"]);
	});

	it("shows no second figure for an entry the answer lacks, or for the number itself", () => {
		expect(figures({ value: "m1", secondary: "gone" })).toEqual(["5,838", undefined]);
		cleanup();
		expect(figures({ value: "m1", secondary: "m1" })).toEqual(["5,838", undefined]);
	});

	it("falls back to its own choice when the entry named to show large is not in the answer", () => {
		expect(figures({ value: "gone", secondary: "m1" })).toEqual(["30%", "5,838 Sessions"]);
	});
});
