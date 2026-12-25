import type { ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ENGLISH, type Messages, NumberTile, numberTarget } from "../src/index";

afterEach(cleanup);

// A number tile with a target (`display.target`): the entry its number fills toward, read from
// the same row as the number. Under the number one line says how much of it is reached, in the
// tile's own words ("72.4% of Goal 500"); a target the measure is better under is a limit, and
// past it the line says so. A value that fills toward nothing (an average) says only whether
// it is over or under. The target's own column is never also the number or its second figure.

const SIGNUPS: ResultColumn = {
	id: "m1",
	role: "measure",
	label: "Signups",
	type: "int",
	additive: true,
};
const GOAL: ResultColumn = { id: "c1", role: "calc", label: "Goal", type: "number" };
const SPEND: ResultColumn = {
	id: "m1",
	role: "measure",
	label: "Spend",
	type: "decimal",
	additive: true,
	better: "lower",
};
const BUDGET: ResultColumn = { id: "c1", role: "calc", label: "Budget", type: "number" };
const RESPONSE: ResultColumn = {
	id: "m1",
	role: "measure",
	label: "Response time",
	type: "float",
	format: "duration",
	unit: "second",
	additive: false,
	better: "lower",
};
const TARGET: ResultColumn = {
	id: "c1",
	role: "calc",
	label: "Target",
	type: "float",
	format: "duration",
	unit: "second",
};
const RATE: ResultColumn = {
	id: "m1",
	role: "measure",
	label: "Conversion",
	type: "float",
	format: "percent",
	fraction: true,
	additive: false,
};
const RATE_GOAL: ResultColumn = {
	id: "c1",
	role: "calc",
	label: "Goal",
	type: "float",
	format: "percent",
	fraction: true,
};

/** One row of a value and its target. */
const of = (value: ResultColumn, target: ResultColumn, cells: unknown[]) =>
	({ columns: [value, target], rows: [cells] }) as unknown as TileAnswer;

/** A number tile's props for an answer and a display. */
const props = (
	given: TileAnswer,
	display: Record<string, unknown>,
	messages: Messages = ENGLISH,
) => ({
	answer: given,
	widget: { kind: "number" as const, title: "Signups", queries: {}, display },
	locale: "en-US",
	messages,
});

/** What a widget with a target has: its query's calc as the target. */
const TARGETED = { target: "c1" };

/** What the tile writes: its number, the line about its target, and its second figure. */
function drawn(given: TileAnswer, display: Record<string, unknown>) {
	const { container } = render(<NumberTile {...props(given, display)} />);
	return {
		number: container.querySelector(".dd-number-whole")?.textContent,
		line: container.querySelector(".dd-number-target")?.textContent,
		second: container.querySelector(".dd-number-secondary")?.textContent,
	};
}

it("rounds the budget fraction once, from the same decimal cells shown in the tile", () => {
	const given = of(SPEND, BUDGET, [
		{ t: "decimal", v: "4.02" },
		{ t: "decimal", v: "10.72" },
	]);
	expect(drawn(given, TARGETED).line).toContain("37.5%");
});

/** The line about the target a tile writes, for a widget with a target unless said. */
const line = (given: TileAnswer, display: Record<string, unknown> = TARGETED) =>
	drawn(given, display).line;

/** Whether the line under the number says it is past a limit, as the theme reads it. */
const over = () => document.querySelector<HTMLElement>(".dd-number-target")?.dataset["over"];

/** Whether the line says the target is met on its better side, as the theme reads it. */
const met = () => document.querySelector<HTMLElement>(".dd-number-target")?.dataset["met"];

/** A host's own words for the line, in French. */
const FRENCH: Messages = {
	...ENGLISH,
	targetShare: ({ share, label, target, over: past }) =>
		`${share} de ${label} ${target}${past ? " (dépassé)" : ""}`,
	targetStands: ({ way, label, target }) => `${way} ${label} ${target}`,
};

describe("a number tile with a target", () => {
	it.each([
		["under it", 362, "72.4% of Goal 500"],
		["at it", 500, "100% of Goal 500"],
		["past it", 560, "112% of Goal 500"],
	])("says how much of a goal is reached, %s", (_name, value, said) => {
		expect(line(of(SIGNUPS, GOAL, [value, 500]))).toBe(said);
	});

	it("never says a goal not reached is the whole of it", () => {
		expect(line(of(SIGNUPS, GOAL, [998, 1000]))).toBe("99.8% of Goal 1,000");
	});

	it("writes the target by its own column's format", () => {
		const money: ResultColumn = { ...GOAL, type: "decimal", format: "currency", unit: "USD" };
		const revenue: ResultColumn = { ...SIGNUPS, type: "decimal", unit: "USD" };
		expect(
			line(
				of(revenue, money, [
					{ t: "decimal", v: "36200" },
					{ t: "decimal", v: "50000" },
				]),
			),
		).toBe("72.4% of Goal $50,000");
	});

	it("reads a limit when the measure is better lower: under it plainly, past it as over", () => {
		expect(line(of(SPEND, BUDGET, [28_800, 40_000]))).toBe("72% of Budget 40,000");
		expect(over()).toBeUndefined();
		cleanup();
		expect(line(of(SPEND, BUDGET, [44_800, 40_000]))).toBe("112% of Budget 40,000, over");
		expect(over()).toBe("true");
	});

	it("marks nothing over a goal reached: past a goal is not past a limit", () => {
		render(<NumberTile {...props(of(SIGNUPS, GOAL, [560, 500]), TARGETED)} />);
		expect(over()).toBeUndefined();
	});

	it("marks a goal the measure is better higher as missed when the number is short of it", () => {
		const score: ResultColumn = {
			id: "m1",
			role: "measure",
			label: "Score",
			type: "float",
			additive: false,
			better: "higher",
		};
		const goal: ResultColumn = { id: "c1", role: "calc", label: "Goal", type: "float" };
		render(<NumberTile {...props(of(score, goal, [4.01, 4.5]), TARGETED)} />);
		expect(over()).toBe("true");
		cleanup();
		render(<NumberTile {...props(of(score, goal, [4.7, 4.5]), TARGETED)} />);
		expect(over()).toBeUndefined();
		// Met, where the measure says which way is better: the good colour, as a table's cell.
		expect(met()).toBe("true");
	});

	it("marks nothing met where the measure does not say which way is better", () => {
		render(<NumberTile {...props(of(SIGNUPS, GOAL, [560, 500]), TARGETED)} />);
		expect(met()).toBeUndefined();
	});

	it("says a share against a goal as a share of it: a share fills up", () => {
		expect(line(of(RATE, RATE_GOAL, [0.18, 0.25]))).toBe("72% of Goal 25%");
	});

	it.each([
		["over", 16_200, "Over Target 4h"],
		["under", 12_600, "Under Target 4h"],
		["at", 14_400, "At Target 4h"],
	])("says a value that fills toward nothing is %s its target, in words", (_n, value, said) => {
		expect(line(of(RESPONSE, TARGET, [value, 14_400]))).toBe(said);
	});

	it("says over or under where the target is zero or less, as nothing fills toward it", () => {
		expect(line(of(SIGNUPS, GOAL, [12, 0]))).toBe("Over Goal 0");
		expect(line(of(SIGNUPS, GOAL, [12, -5]))).toBe("Over Goal −5");
	});

	it("says nothing where there is no value or no target to stand against", () => {
		expect(line(of(SIGNUPS, GOAL, [null, 500]))).toBeUndefined();
		expect(line(of(SIGNUPS, GOAL, [362, null]))).toBeUndefined();
	});

	it("says nothing for a target that is no value of the answer", () => {
		expect(line(of(SIGNUPS, GOAL, [362, 500]), { target: "gone" })).toBeUndefined();
	});

	it("never shows the target's column large, nor as the second figure", () => {
		// With nothing named the number is a calc when there is one: never the target's.
		expect(drawn(of(SIGNUPS, GOAL, [362, 500]), TARGETED)).toEqual({
			number: "362",
			line: "72.4% of Goal 500",
			second: undefined,
		});
		expect(drawn(of(SIGNUPS, GOAL, [362, 500]), { target: "c1", secondary: "c1" }).second).toBe(
			undefined,
		);
	});

	it("is no target when it names the number itself", () => {
		expect(drawn(of(SIGNUPS, GOAL, [362, 500]), { value: "m1", target: "m1" })).toEqual({
			number: "362",
			line: undefined,
			second: undefined,
		});
	});

	it("reads the target from the total row, as the number is read", () => {
		const plan: ResultColumn = { id: "d1", role: "dimension", label: "Plan", type: "string" };
		const given = {
			columns: [plan, SIGNUPS, GOAL],
			rows: [
				["Pro", 100, 200],
				[{ mark: "all" }, 362, 500],
			],
		} as unknown as TileAnswer;
		expect(drawn(given, TARGETED)).toMatchObject({ number: "362", line: "72.4% of Goal 500" });
	});

	it("is written in the host's words", () => {
		render(<NumberTile {...props(of(SPEND, BUDGET, [44_800, 40_000]), TARGETED, FRENCH)} />);
		expect(document.querySelector(".dd-number-target")?.textContent).toBe(
			"112% de Budget 40,000 (dépassé)",
		);
	});

	it("is read for a chart kit: the two figures, whether a ring fills, and whether a limit is passed", () => {
		const read = numberTarget(props(of(SPEND, BUDGET, [44_800, 40_000]), { target: "c1" }));
		expect(read).toMatchObject({
			value: { column: SPEND, cell: 44_800 },
			target: { column: BUDGET, cell: 40_000 },
			fills: true,
			over: true,
		});
		expect(
			numberTarget(props(of(RESPONSE, TARGET, [16_200, 14_400]), { target: "c1" })),
		).toMatchObject({ fills: false });
		expect(numberTarget(props(of(SIGNUPS, GOAL, [362, 500]), {}))).toBeUndefined();
	});

	it("reads the target as the host's decimals write it, and never a part as all of it", () => {
		const written = (value: number, asked: { percentPlaces?: number } = {}) => {
			const { container } = render(
				<NumberTile {...props(of(RATE, RATE_GOAL, [value, 0.25]), TARGETED)} {...asked} />,
			);
			const text = container.querySelector(".dd-number-target")?.textContent;
			cleanup();
			return text;
		};
		expect([
			written(0.2),
			written(0.2, { percentPlaces: 1 }),
			written(0.249999, { percentPlaces: 1 }),
			written(0.249999, { percentPlaces: 4 }),
		]).toEqual([
			"80% of Goal 25%",
			"80.0% of Goal 25.0%",
			"99.99% of Goal 25.0%",
			"99.9996% of Goal 25.0000%",
		]);
	});
});
