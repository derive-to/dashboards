import { barChart, columnChart } from "@derive-to/dashboards-charts";
import type { ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BarTile } from "../src/kinds/bar";
import {
	answer,
	DONE,
	HOURS,
	type Kind,
	PRIORITY,
	planOf,
	rowOf,
	STATUS,
	TASKS,
	tileEnv,
	tileProps,
} from "./answer-parts";
import { weekly, weeklyTasksAndHours } from "./answers";
import { stubResizeObserver } from "./stubs";

// The bar tile's display options beyond `against`: a goal, names inside the bars, a level the
// bars are read around, and columns shaded by value. One case for each reaching the chart, and
// one for each case the tile leaves an option out, with what it says under the chart.

vi.mock("@derive-to/dashboards-charts", async (importOriginal) => {
	const charts = await importOriginal<typeof import("@derive-to/dashboards-charts")>();
	return {
		...charts,
		barChart: vi.fn<typeof charts.barChart>(charts.barChart),
		columnChart: vi.fn<typeof charts.columnChart>(charts.columnChart),
	};
});

beforeAll(() => {
	stubResizeObserver(480, 280);
});
beforeEach(() => {
	vi.mocked(barChart).mockClear();
	vi.mocked(columnChart).mockClear();
});
afterEach(cleanup);

const ENV = tileEnv({ width: 480, height: 280 });

/** A calc of the query, its column as an answer has it. */
const calc = (id: string, label: string, more: Partial<ResultColumn> = {}): ResultColumn => ({
	id,
	role: "calc",
	label,
	type: "float",
	additive: false,
	...more,
});

const PLAN: ResultColumn = { ...HOURS, label: "Plan" };
const AVERAGE = calc("c1", "Average");

/** Tasks and the plan for each, by status. */
const tasksAndPlan = answer(
	[STATUS, TASKS, PLAN],
	[
		["open", 4, 6],
		["done", 9, 8],
	],
);

/** Tasks by status, and the average over every status: one value, the same in every row. */
const tasksAndAverage = answer(
	[STATUS, TASKS, AVERAGE],
	[
		["open", 4, 6.5],
		["done", 9, 6.5],
		[{ mark: "all" }, 13, 6.5],
	],
);

/** Tasks by status, and a calc whose value is not the same in every row. */
const tasksAndShare = answer(
	[STATUS, TASKS, AVERAGE],
	[
		["open", 4, 0.3],
		["done", 9, 0.7],
	],
);

/** The share done by status, and the share done over every status: a level that is a share. */
const doneAndOverall = answer(
	[STATUS, DONE, calc("c1", "Overall", { format: "percent", fraction: true })],
	[
		["open", 0.25, 0.5],
		["done", 0.75, 0.5],
	],
);

/** A bar tile's plan for an answer, with the widget's display options. */
const planFor = (of: TileAnswer, display: Record<string, unknown>, kind: Kind = "bar") =>
	planOf({ ...tileProps(of, kind), widget: { kind, title: "Tasks", queries: {}, display } }, kind);

/** The scene a bar tile draws, and the options its last chart was asked for. */
function drawnBy(of: TileAnswer, display: Record<string, unknown>, kind: Kind = "bar") {
	const plan = planFor(of, display, kind);
	const scene = plan?.draw(ENV);
	return {
		plan,
		scene,
		bars: vi.mocked(barChart).mock.lastCall?.[1],
		columns: vi.mocked(columnChart).mock.lastCall?.[1],
	};
}

/** The answer's row each bar's value opens, in the order the bars are drawn. */
function openedBy(of: TileAnswer, display: Record<string, unknown>) {
	const plan = planFor(of, display);
	const stops = plan?.draw(ENV).hover?.stops ?? [];
	return stops.map((stop) => {
		const [item] = stop.items;
		return plan === undefined || item === undefined ? undefined : rowOf(plan, stop, item)?.row;
	});
}

describe("a bar tile read against a goal", () => {
	it("reads a bare goal in the rate's units and writes the gap in points", () => {
		const a = answer(
			[STATUS, { ...DONE, id: "c2", role: "calc" }, AVERAGE],
			[
				["open", 0.55, 0.5],
				["done", 0.35, 0.5],
			],
		);
		const { bars } = drawnBy(a, { against: "c1", goal: true });
		expect(bars?.goal).toBe(true);
		expect(bars?.points?.(0.05)).toBe("5 pts");
	});

	it("asks its chart to read what the bars are read against as a goal", () => {
		const { bars, scene } = drawnBy(tasksAndPlan, { against: "m2", goal: true });
		expect(bars).toMatchObject({ goal: true, againstLabel: "Plan" });
		expect(scene?.footnote).not.toMatch(/No goal/u);
	});

	it("draws no goal, and says so, when it reads its bars against nothing", () => {
		const { bars, scene } = drawnBy(tasksAndPlan, { goal: true });
		expect(bars?.goal).toBeUndefined();
		expect(scene?.footnote).toContain(
			"No goal is drawn: there is no value to read the bars against.",
		);
	});
});

describe("a bar tile with its names inside the bars", () => {
	it("sorts its bars by value, unless its query gives the rows an order of its own", () => {
		const ownOrder = {
			kind: "aggregate" as const,
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [{ id: "d1", member: "task.status" }],
			order: [{ id: "o1", by: "m1", dir: "asc" as const }],
		};
		const props = tileProps(tasksAndPlan, "bar");
		planOf(props, "bar")?.draw(ENV);
		expect(vi.mocked(barChart).mock.lastCall?.[1].sort).toBe("value");
		const widget = { kind: "bar", title: "Tasks", queries: { main: ownOrder } };
		planOf({ ...props, widget }, "bar")?.draw(ENV);
		expect(vi.mocked(barChart).mock.lastCall?.[1].sort).toBe("given");
	});

	it("asks its chart for the names inside", () => {
		expect(drawnBy(tasksAndPlan, { namesInside: true }).bars?.names).toBe("inside");
	});

	it("keeps the names beside the bars with a goal, and says so", () => {
		const { bars, scene } = drawnBy(tasksAndPlan, { against: "m2", goal: true, namesInside: true });
		expect([bars?.goal, bars?.names]).toEqual([true, undefined]);
		expect(scene?.footnote).toContain(
			"The names are beside the bars: a goal leaves no room for them inside.",
		);
	});
});

describe("a bar tile read around a level", () => {
	it("reads its bars around the value of the entry it names, the same in every row, named by its label", () => {
		const { bars, plan } = drawnBy(tasksAndAverage, { around: "c1" });
		expect(bars?.around).toEqual({ value: 6.5, label: "Average" });
		expect(plan?.notDrawn).toEqual([]);
		expect(plan?.draw(ENV).hover?.stops.map((stop) => stop.title)).toEqual(["done", "open"]);
	});

	it("writes a share's difference from the level in points", () => {
		const { bars } = drawnBy(doneAndOverall, { around: "c1" });
		expect(bars?.around).toEqual({ value: 0.5, label: "Overall" });
		expect(bars?.points?.(0.04)).toBe("4 pts");
		expect(bars?.points?.(0.001)).toBe("0.1 pts");
	});

	it("gives no points writer for a measure that is no share", () => {
		expect(drawnBy(tasksAndAverage, { around: "c1" }).bars?.points).toBeUndefined();
	});

	it("reads a line tile's bars by category around its level too", () => {
		expect(drawnBy(tasksAndAverage, { around: "c1" }, "line").bars?.around).toEqual({
			value: 6.5,
			label: "Average",
		});
	});

	it.each<[string, TileAnswer, Record<string, unknown>, string]>([
		[
			"a value not the same in every row",
			tasksAndShare,
			{ around: "c1" },
			"The bars are not read around Average: it is not one value in every row.",
		],
		[
			"a value the bars are read against too",
			answer(
				[STATUS, TASKS, PLAN, AVERAGE],
				[
					["open", 4, 6, 6.5],
					["done", 9, 8, 6.5],
				],
			),
			{ against: "m2", around: "c1" },
			"The bars are not read around Average: they are read against Plan.",
		],
		[
			"bars that are split",
			answer(
				[STATUS, PRIORITY, TASKS, AVERAGE],
				[
					["open", "high", 2, 6.5],
					["open", "low", 4, 6.5],
					["done", "high", 5, 6.5],
				],
			),
			{ around: "c1" },
			"The bars are not read around Average: they are split.",
		],
		[
			"the only value there is",
			answer(
				[STATUS, AVERAGE],
				[
					["open", 6.5],
					["done", 6.5],
				],
			),
			{ around: "c1" },
			"The bars are not read around Average: it is the only value.",
		],
		[
			"a value in another unit than the bars",
			answer(
				[STATUS, TASKS, calc("c1", "Overall", { format: "percent", fraction: true })],
				[
					["open", 4, 0.5],
					["done", 9, 0.5],
				],
			),
			{ around: "c1" },
			"The bars are not read around Overall: it is in another unit than the bars.",
		],
		[
			"a name the answer does not have",
			tasksAndAverage,
			{ around: "gone" },
			"The bars are not read around gone: the answer has no such value.",
		],
	])("is not read around %s, and says so", (_, of, display, said) => {
		const { bars, scene } = drawnBy(of, display);
		expect(bars?.around).toBeUndefined();
		expect(scene?.footnote).toContain(said);
	});

	it("draws an entry that is no level as it draws it with no level named", () => {
		drawnBy(tasksAndShare, {});
		const plain = vi.mocked(barChart).mock.lastCall?.[0];
		drawnBy(tasksAndShare, { around: "c1" });
		expect(vi.mocked(barChart).mock.lastCall?.[0]).toEqual(plain);
	});

	it("draws its bars of the measures when the level is the one calc, which alone would be drawn", () => {
		const { plan } = drawnBy(tasksAndAverage, { around: "c1" });
		expect(plan?.drawn.series.map((s) => s.label)).toEqual(["Tasks"]);
	});

	it("opens the answer's own row from a bar read around a level", () => {
		expect(openedBy(tasksAndAverage, { around: "c1" })).toEqual([1, 0]);
	});
});

describe("a bar tile's columns shaded by value", () => {
	it("passes the saved choices for partial periods and automatic labels to columns", () => {
		expect(drawnBy(weekly, { striped: true, valueLabels: true }).columns).toMatchObject({
			partial: "striped",
			valueLabels: "auto",
		});
	});
	it("asks its chart to shade one series over time", () => {
		expect(drawnBy(weekly, { shade: true }).columns).toMatchObject({ shade: true });
	});

	it("shades nothing of two series, and says so", () => {
		const { columns, scene } = drawnBy(weeklyTasksAndHours, { shade: true });
		expect(columns?.shade).toBeUndefined();
		expect(scene?.footnote).toContain(
			"The columns are not shaded by value: shading takes one series, and the tile draws 2.",
		);
	});

	it("shades no bars by category, and says so", () => {
		const { bars, scene } = drawnBy(tasksAndPlan, { shade: true });
		expect(bars).toBeDefined();
		expect(scene?.footnote).toContain(
			"The bars are not shaded by value: only columns over time are.",
		);
	});
});

describe("a bar tile's note", () => {
	it("is said under the chart, inside its box", () => {
		const props = tileProps(tasksAndPlan, "bar");
		const { container } = render(
			<BarTile {...props} widget={{ ...props.widget, display: { goal: true } }} />,
		);
		expect(container.querySelector(".dd-chart .dd-chart-note")?.textContent).toContain(
			"No goal is drawn: there is no value to read the bars against.",
		);
	});

	it("says nothing of an option a tile does not set", () => {
		expect(String(drawnBy(tasksAndPlan, { against: "m2" }).scene?.footnote)).not.toMatch(
			/goal|around|shaded|beside/u,
		);
	});
});
