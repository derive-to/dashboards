import type { TileAnswer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import {
	answer,
	DONE,
	HOURS,
	type Kind,
	planOf,
	REVENUE,
	STATUS,
	TASKS,
	tileEnv,
	tileProps,
	WEEK,
} from "./answer-parts";
import { byStatus, weekly, weeklyByStatus, weeklyTasksAndHours, weeklyWithNoWeek } from "./answers";

// What a tile must never do with an answer its kind was not made for: add up what does not add
// up, read one unit in another's words, hide a number, or name a picture it did not draw.

const ENV = tileEnv({ width: 480, height: 280 });

/** What a tile draws of an answer: the kind it says it drew, its summary, and what it leaves out. */
function drawnBy(of: TileAnswer, kind: Kind, display: Record<string, unknown> = {}) {
	const widget = { kind, title: "Signup", queries: {}, display };
	const plan = planOf({ ...tileProps(of, kind), widget }, kind);
	const scene = plan?.draw(ENV);
	const stops = scene?.hover?.stops ?? [];
	return {
		drew: plan?.drew,
		summary: scene?.summary ?? "",
		notDrawn: plan?.notDrawn,
		values: stops.map((stop) => [stop.title, ...stop.items.map((item) => item.value)]),
	};
}

/** Counts and an amount with no field to group by: steps in two units. */
const mixedSteps = answer(
	[TASKS, { ...TASKS, id: "m2", label: "Saved" }, REVENUE],
	[[100, 40, 900]],
);
/** A step below zero, by status. */
const withLoss = answer(
	[STATUS, TASKS],
	[
		["open", 12],
		["refunded", -20],
	],
);

describe("an area tile", () => {
	it("never stacks separate measures, nor reads one as a share of both: they are lines", () => {
		const plain = drawnBy(weeklyTasksAndHours, "area");
		expect([plain.drew, plain.summary.startsWith("Line chart")]).toEqual(["line", true]);
		const shared = drawnBy(weeklyTasksAndHours, "area", { share: true });
		expect([shared.drew, shared.summary.includes("%")]).toEqual(["line", false]);
	});

	it("says it drew lines of a rate, and columns of one period: its caption names the picture", () => {
		const rate = { ...weeklyByStatus, columns: [WEEK, STATUS, DONE] };
		expect(drawnBy(rate, "area").drew).toBe("line");
		const onePeriod = { ...weeklyByStatus, rows: weeklyByStatus.rows.slice(0, 2) };
		expect(drawnBy(onePeriod, "area").drew).toBe("bar");
		expect(drawnBy(weeklyByStatus, "area").drew).toBe("area");
	});
});

describe("a funnel tile", () => {
	it.each([
		["two counts and an amount", mixedSteps, ["Tasks", "Saved"], ["Revenue"]],
		[
			"three units, the counts apart",
			answer([TASKS, REVENUE, HOURS, DONE], [[100, 999, 40, 0.32]]),
			["Tasks", "Hours"],
			["Revenue", "Done"],
		],
	] as const)(
		"takes steps in one unit: a value in another is named under the chart, not read as a step (%s)",
		(_name, of, steps, left) => {
			const { values, notDrawn } = drawnBy(of, "funnel");
			expect(values.map(([title]) => title)).toEqual(steps);
			expect(notDrawn).toEqual(left);
		},
	);

	it("names a grouped answer's values by their measure, and separate values by the widget", () => {
		expect(
			drawnBy(
				answer(
					[STATUS, TASKS],
					[
						["entered", 20],
						["saved", 10],
					],
				),
				"funnel",
			).summary.startsWith("Funnel of Tasks"),
		).toBe(true);
		expect(drawnBy(byStatus, "funnel").drew).toBe("bar");
		expect(drawnBy(mixedSteps, "funnel").summary.startsWith("Funnel of Signup")).toBe(true);
	});

	it("writes a step as the answer writes its cell, every digit of an exact amount", () => {
		const exact = answer(
			[STATUS, { ...REVENUE, type: "decimal" }],
			[
				["billed", { t: "decimal", v: "9007199254740993.25" }],
				["paid", { t: "decimal", v: "9007199254740992.75" }],
			],
		);
		expect(drawnBy(exact, "funnel").values).toEqual([
			["billed", "$9,007,199,254,740,993.25"],
			["paid", "$9,007,199,254,740,992.75"],
		]);
		expect(drawnBy(exact, "heatmap").values.map(([, value]) => value)).toEqual([
			"$9,007,199,254,740,993.25",
			"$9,007,199,254,740,992.75",
		]);
	});

	it("draws an answer over time as columns over time: a funnel has no time axis", () => {
		const { drew, summary } = drawnBy(weekly, "funnel");
		expect([drew, summary.startsWith("Column chart")]).toEqual(["bar", true]);
	});

	it("draws bars where a step is below zero, so the number is still there to read", () => {
		const { drew, values } = drawnBy(withLoss, "funnel");
		expect(drew).toBe("bar");
		expect(values).toEqual([
			["open", "12"],
			["refunded", "\u221220"],
		]);
	});
});

describe("a heatmap", () => {
	it("names a row with no time bucket under the chart, as a line tile does", () => {
		expect(drawnBy(weeklyWithNoWeek, "heatmap").notDrawn).toEqual(
			drawnBy(weeklyWithNoWeek, "line").notDrawn,
		);
		expect(drawnBy(weeklyWithNoWeek, "line").notDrawn).not.toEqual([]);
	});
});

const DAY_MS = 86_400_000;
const START = Date.UTC(2025, 0, 1);
const dayText = (i: number) => new Date(START + i * DAY_MS).toISOString().slice(0, 10);
const edge = (i: number) => `${dayText(i)}T00:00:00.000000Z`;

/** Tasks by day and status over many days: day `i` has `i` open tasks and one done. */
function daily(days: number): TileAnswer {
	const order = Array.from({ length: days }, (_unused, i) => i);
	const buckets = order.map((i) => ({ label: dayText(i), from: edge(i), to: edge(i + 1) }));
	const rows = order.flatMap((i) => [
		[dayText(i), "open", i],
		[dayText(i), "done", 1],
	]);
	return answer([{ ...WEEK, label: "Day", grain: "day" }, STATUS, TASKS], rows, {
		time: { grain: "day", buckets },
	});
}

/** A heatmap's stops for some days, and the point each opens. */
function gridOf(days: number, of = daily(days)) {
	const plan = planOf(tileProps(of, "heatmap"), "heatmap");
	const scene = plan?.draw(ENV);
	const stops = scene?.hover?.stops ?? [];
	return { summary: scene?.summary, stops, opens: stops.map((stop) => plan?.pointOf(stop)) };
}

describe("a heatmap over more days than it has room for", () => {
	const { stops, opens, summary } = gridOf(1200);

	it("draws neighbouring days in one column, never more columns than pixels", () => {
		expect(stops.length).toBeLessThanOrEqual(2 * ENV.width);
		expect(stops.length).toBeGreaterThan(2 * 100);
	});

	it("shades a shared column by the average of its days, says so, and opens no one row", () => {
		const first = stops.find((stop) => stop.title.startsWith("open"));
		const days = 1200 / (stops.length / 2);
		expect(first?.items.map((item) => [item.label, item.value])).toEqual([
			["Tasks", String((days - 1) / 2)],
		]);
		expect(first?.note).toBe(`drawn as an average of ${String(days)}`);
		expect(summary).toContain(`Each column is the average of ${String(days)} days.`);
		expect(opens.filter((point) => point !== undefined)).toEqual([]);
	});

	it("keeps a finite constant even when summing the cells would overflow", () => {
		const data = daily(1200);
		const of = {
			...data,
			rows: data.rows.map((row) => [...row.slice(0, 2), 1e308]),
		};
		const { stops: cells } = gridOf(1200, of);
		expect(cells.length).toBeGreaterThan(0);
		expect(cells.every((cell) => cell.items.length === 1)).toBe(true);
	});

	it("keeps a column a day, each opening its row, where the days fit", () => {
		const few = gridOf(30);
		expect(few.stops.length).toBe(60);
		expect(few.opens.filter((point) => point === undefined)).toEqual([]);
	});
});

/** Tasks by status and by week, every value one that is not a number a chart draws. */
const NOT_NUMBERS = [
	answer([STATUS, TASKS], [["open", Number.NaN]]),
	{ ...weekly, rows: weekly.rows.map(([week]) => [week ?? null, Number.POSITIVE_INFINITY]) },
];

describe("an answer whose only values are not numbers a chart draws", () => {
	it.each([
		"line",
		"bar",
		"area",
		"multiples",
		"heatmap",
		"funnel",
		"parts",
		"density",
		"scatter",
		"calendar",
		"slope",
		"interval",
		"chord",
		"loom",
	] as const)("has nothing for a %s tile to draw, by category or over time", (kind) => {
		expect(NOT_NUMBERS.map((of) => planOf(tileProps(of, kind), kind)?.empty)).toEqual([true, true]);
	});
});
