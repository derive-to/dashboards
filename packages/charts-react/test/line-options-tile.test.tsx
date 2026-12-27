import { lineChart } from "@derive-to/dashboards-charts";
import type { ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	answer,
	DONE,
	planOf,
	STATUS,
	TASKS,
	tileEnv,
	tileProps,
	time,
	WEEK,
} from "./answer-parts";
import { weekly, weeklyByStatus, weeklyTasksAndHours, weeklyTwoUnits } from "./answers";

// The line tile's display options: a level one line is read around, and a fill between two
// lines or between a line and its own period before. One case for each reaching the chart, and
// one for each case the tile leaves an option out, with what it says under the chart. The fill
// to the period before is the first chart to read the comparison period: its buckets are laid
// place for place against this period's.

vi.mock("@derive-to/dashboards-charts", async (importOriginal) => {
	const charts = await importOriginal<typeof import("@derive-to/dashboards-charts")>();
	return { ...charts, lineChart: vi.fn<typeof charts.lineChart>(charts.lineChart) };
});

beforeEach(() => {
	vi.mocked(lineChart).mockClear();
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

const GOAL = calc("c1", "Goal");

/** Tasks per week, and a goal of 8 in every week. */
const weeklyAndGoal = answer(
	[WEEK, TASKS, GOAL],
	[
		["2026-11-09", 12, 8],
		["2026-11-16", 5, 8],
	],
	{ time },
);

/** The two weeks before, as the comparison period of `time`. */
const before = {
	range: { from: "2026-10-26T00:00:00Z", to: "2026-11-09T00:00:00Z" },
	time: {
		grain: "week" as const,
		buckets: [
			{
				label: "2026-10-26",
				from: "2026-10-26T00:00:00.000000Z",
				to: "2026-11-02T00:00:00.000000Z",
			},
			{
				label: "2026-11-02",
				from: "2026-11-02T00:00:00.000000Z",
				to: "2026-11-09T00:00:00.000000Z",
			},
		],
	},
};

/** Tasks per week, compared with the two weeks before; the comparison's rows newest first. */
const weeklyCompared: TileAnswer = {
	...weekly,
	compare: {
		...before,
		rows: [
			["2026-11-02", 7],
			["2026-10-26", 10],
		],
	},
};

/** A line tile's plan for an answer, with the widget's display options. */
const planFor = (of: TileAnswer, display: Record<string, unknown>) =>
	planOf(
		{ ...tileProps(of, "line"), widget: { kind: "line", title: "Tasks", queries: {}, display } },
		"line",
	);

/** The scene a line tile draws, and the table and options its chart was asked for. */
function drawnBy(of: TileAnswer, display: Record<string, unknown> = {}) {
	const plan = planFor(of, display);
	const scene = plan?.draw(ENV);
	const call = vi.mocked(lineChart).mock.lastCall;
	return { plan, scene, table: call?.[0], options: call?.[1] };
}

describe("a line tile's axis and gaps", () => {
	it("starts at zero and joins its gaps when the widget asks, and not otherwise", () => {
		expect(drawnBy(weekly, { fromZero: true, joinGaps: true }).options).toEqual({
			zero: true,
			joinGaps: true,
		});
		expect(drawnBy(weekly).options).toEqual({});
	});
});

describe("a line tile read around a level", () => {
	it("reads its one line around the value of the entry it names, which it does not draw as a line", () => {
		const { options, table, plan } = drawnBy(weeklyAndGoal, { around: "c1" });
		expect(options?.around).toEqual({ value: 8, label: "Goal" });
		expect(table?.series.map((s) => s.label)).toEqual(["Tasks"]);
		expect(plan?.notDrawn).toEqual([]);
	});

	it("writes a share's difference from the level in points", () => {
		const of = answer(
			[WEEK, DONE, calc("c1", "Overall", { format: "percent", fraction: true })],
			[
				["2026-11-09", 0.4, 0.5],
				["2026-11-16", 0.6, 0.5],
			],
			{ time },
		);
		const { options } = drawnBy(of, { around: "c1" });
		expect(options?.around).toEqual({ value: 0.5, label: "Overall" });
		expect(options?.points?.(0.1)).toBe("10 pts");
	});

	it.each<[string, TileAnswer, Record<string, unknown>, string]>([
		[
			"several lines",
			answer(
				[WEEK, TASKS, { ...TASKS, id: "m2", label: "Hours" }, GOAL],
				[
					["2026-11-09", 4, 12, 8],
					["2026-11-16", 6, 3, 8],
				],
				{ time },
			),
			{ around: "c1" },
			"The line is not read around Goal: one line is read around a level, and the tile draws 2.",
		],
		[
			"lines that are split",
			answer(
				[WEEK, STATUS, TASKS, GOAL],
				[
					["2026-11-09", "open", 7, 8],
					["2026-11-09", "done", 2, 8],
					["2026-11-16", "open", 3, 8],
				],
				{ time },
			),
			{ around: "c1" },
			"The line is not read around Goal: the lines are split.",
		],
		[
			"a value not the same in every week",
			weeklyTasksAndHours,
			{ around: "m2" },
			"The line is not read around Hours: it is not one value in every row.",
		],
		[
			"a fill between lines",
			answer(
				[WEEK, TASKS, { ...TASKS, id: "m2", label: "Hours" }, GOAL],
				[
					["2026-11-09", 4, 12, 8],
					["2026-11-16", 6, 3, 8],
				],
				{ time },
			),
			{ around: "c1", between: ["m1", "m2"] },
			"The line is not read around Goal: the lines are filled between instead.",
		],
		[
			"a value in another unit than the line",
			answer(
				[WEEK, TASKS, calc("c1", "Budget", { unit: "USD" })],
				[
					["2026-11-09", 12, 500],
					["2026-11-16", 5, 500],
				],
				{ time },
			),
			{ around: "c1" },
			"The line is not read around Budget: it is in another unit than the line.",
		],
	])("is not read around with %s, and says so", (_, of, display, said) => {
		const { options, scene } = drawnBy(of, display);
		expect(options?.around).toBeUndefined();
		expect(scene?.footnote).toContain(said);
	});
});

describe("a line tile filled between two lines", () => {
	it("fills between the two series the entries it names are drawn as", () => {
		const { options } = drawnBy(weeklyTasksAndHours, { between: ["m1", "m2"] });
		expect(options?.between).toEqual(["m1", "m2"]);
	});

	it.each<[string, TileAnswer, Record<string, unknown>, string]>([
		[
			"split lines",
			weeklyByStatus,
			{ between: ["m1"] },
			"Nothing is filled between: the lines are split.",
		],
		[
			"three entries",
			weeklyTasksAndHours,
			{ between: ["m1", "m2", "m1"] },
			"Nothing is filled between: it names one or two values.",
		],
		[
			"one entry twice",
			weeklyTasksAndHours,
			{ between: ["m1", "m1"] },
			"Nothing is filled between: it names Tasks twice.",
		],
		[
			"an entry in another unit, not drawn as a line on the first axis",
			weeklyTwoUnits,
			{ between: ["m1", "m3"] },
			"Nothing is filled between: Revenue is not drawn as a line.",
		],
		[
			"one entry and no period to compare with",
			weekly,
			{ between: ["m1"] },
			"Nothing is filled between: filling to the period before needs a period to compare with.",
		],
	])("fills nothing for %s, and says so", (_, of, display, said) => {
		const { options, scene } = drawnBy(of, display);
		expect(options?.between).toBeUndefined();
		expect(scene?.footnote).toContain(said);
	});
});

describe("a line tile filled to the period before", () => {
	it("gives the series it names the comparison period's values, bucket for bucket, and fills to them", () => {
		const { options, table } = drawnBy(weeklyCompared, { between: ["m1"] });
		expect(options?.between).toEqual(["m1"]);
		expect(table?.series.map((s) => s.previous)).toEqual([[10, 7]]);
	});

	it("lays the comparison's buckets place for place, a bucket with no row there having no value", () => {
		const gappy: TileAnswer = {
			...weekly,
			compare: { ...before, rows: [["2026-11-02", 7]] },
		};
		expect(drawnBy(gappy, { between: ["m1"] }).table?.series[0]?.previous).toEqual([null, 7]);
	});

	it("draws no period before when no fill asks for it, so a compared line looks as it always has", () => {
		const compared = drawnBy(weeklyCompared);
		const plain = drawnBy(weekly);
		expect(compared.table?.series[0]?.previous).toBeUndefined();
		expect(compared.scene).toEqual(plain.scene);
	});

	it("gives the period before only to the series it fills", () => {
		const two: TileAnswer = {
			...weeklyTasksAndHours,
			compare: {
				...before,
				rows: [
					["2026-10-26", 1, 2],
					["2026-11-02", 3, 4],
				],
			},
		};
		const { table } = drawnBy(two, { between: ["m2"] });
		expect(table?.series.map((s) => s.previous)).toEqual([undefined, [2, 4]]);
	});
});

describe("a line tile's options by category", () => {
	it("fills nothing between bars, and says nothing of it", () => {
		const byStatus = answer(
			[STATUS, TASKS],
			[
				["open", 4],
				["done", 9],
			],
		);
		const { plan, scene } = drawnBy(byStatus, { between: ["m1"] });
		expect(plan?.drew).toBe("bar");
		expect(String(scene?.footnote)).not.toMatch(/filled/u);
	});
});
