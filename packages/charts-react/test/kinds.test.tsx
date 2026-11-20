import type { HoverStop } from "@derive-to/dashboards-charts";
import type { TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH } from "@derive-to/dashboards-react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { CHARTS_RENDERERS } from "../src/index";
import { type Kind, planOf, rowOf } from "../src/plan";
import { answer, DONE, HOURS, STATUS, TASKS, tileEnv, tileProps } from "./answer-parts";
import {
	byStatus,
	byStatusAndPriority,
	doneByStatusAndPriority,
	tasksAndHoursByStatus,
	weeklyByStatus,
} from "./answers";
import { stubResizeObserver } from "./stubs";

beforeAll(() => {
	stubResizeObserver(480, 280);
});
afterEach(cleanup);

// The kinds a chart tile draws beyond lines and bars, one case for each: what it draws of an
// answer, what it says, and which row of the answer each value opens.

const ENV = tileEnv({ width: 480, height: 280 });

/** A tile's plan for an answer, with the widget's display options. */
const planFor = (of: TileAnswer, kind: Kind, display: Record<string, unknown> = {}) =>
	planOf({ ...tileProps(of, kind), widget: { kind, title: "Tasks", queries: {}, display } }, kind);

/** What a plan draws, in words, and the row each of its stops' first value opens. */
function drawnBy(of: TileAnswer, kind: Kind, display: Record<string, unknown> = {}) {
	const plan = planFor(of, kind, display);
	const scene = plan?.draw(ENV);
	const stops = scene?.hover?.stops ?? [];
	const opened = (stop: HoverStop) => {
		const [item] = stop.items;
		return plan === undefined || item === undefined ? undefined : rowOf(plan, stop, item)?.row;
	};
	return {
		drew: plan?.drew,
		summary: scene?.summary,
		rows: stops.map((stop) => [stop.title, opened(stop)]),
		notDrawn: plan?.notDrawn,
		against: stops.map((stop) => stop.items.map((item) => item.aside)),
	};
}

/** Three counts of one source with no field to group by: the steps of a funnel. */
const steps = answer(
	[
		{ ...TASKS, label: "Started" },
		{ ...TASKS, id: "m2", label: "Saw an offer" },
		{ ...TASKS, id: "m3", label: "Saved" },
	],
	[[100, 60, 25]],
);

describe("an area tile", () => {
	it("stacks the parts of a split that adds up, over time, and says how each went", () => {
		const { drew, summary, rows } = drawnBy(weeklyByStatus, "area");
		expect(drew).toBe("area");
		expect(summary).toBe(
			"Stacked area chart of Tasks, 2 series, Nov 9 to Nov 16. open went from 7 to 3 so far; Other went from 2 to 1 so far.",
		);
		// A stop is a week, and its first value open's: rows 0 and 2 of the answer.
		expect(rows).toEqual([
			["Nov 9", 0],
			["Nov 16", 2],
		]);
	});

	it("draws each band as its share of the whole when its widget asks: 7 of 9 is 77.8%", () => {
		expect(drawnBy(weeklyByStatus, "area", { share: true }).summary).toBe(
			"Stacked area chart of Tasks, share of total, 2 series, Nov 9 to Nov 16. open went from 77.8% to 75% so far; Other went from 22.2% to 25% so far.",
		);
	});

	it("draws bars in the answer's order where the answer has no time axis", () => {
		const { drew, rows } = drawnBy(byStatus, "area");
		expect(drew).toBe("bar");
		expect(rows.map(([title]) => title)).toEqual(["open", "done", "blocked", "Other"]);
	});
});

describe("a multiples tile", () => {
	it("draws a small chart for each series, and each of its values opens its own row", () => {
		const { drew, summary, rows } = drawnBy(weeklyByStatus, "multiples");
		expect(drew).toBe("multiples");
		expect(summary).toBe(
			"Small multiples of Tasks, 2 series, Nov 9 to Nov 16. open went from 7 to 3 so far; Other went from 2 to 1 so far.",
		);
		// open's two weeks are rows 0 and 2 of the answer, Other's rows 1 and 3.
		expect(rows).toEqual([
			["Nov 9", 0],
			["Nov 16", 2],
			["Nov 9", 1],
			["Nov 16", 3],
		]);
	});
});

describe("a heatmap tile", () => {
	it("draws one value by two fields, the first down and the second across, each cell its own row", () => {
		const { drew, summary, rows } = drawnBy(byStatusAndPriority, "heatmap");
		expect(drew).toBe("heatmap");
		expect(summary).toBe(
			"Heatmap of Tasks, 3 rows, 2 columns. Highest: done · high, 5. No value: 3 cells.",
		);
		// done · low has no row in the answer; the blocked cells have rows with no value, so nothing to open.
		expect(rows).toEqual([
			["open · high", 0],
			["open · low", 1],
			["done · high", 2],
			["done · low", undefined],
			["blocked · high", undefined],
			["blocked · low", undefined],
		]);
	});

	it("runs the buckets across and the other field down when the answer is over time", () => {
		const { summary, rows } = drawnBy(weeklyByStatus, "heatmap");
		expect(summary).toBe("Heatmap of Tasks, 2 rows, 2 columns. Highest: open · Nov 9, 7.");
		expect(rows).toEqual([
			["open · Nov 9", 0],
			["open · Nov 16", 2],
			["Other · Nov 9", 1],
			["Other · Nov 16", 3],
		]);
	});

	it("draws the first of several values, and names the rest under the chart", () => {
		const { summary, notDrawn } = drawnBy(tasksAndHoursByStatus, "heatmap");
		expect(summary).toBe("Heatmap of Tasks, 2 rows, 1 column. Highest: done · Tasks, 9.");
		expect(notDrawn).toEqual(["Hours"]);
	});

	it("shades a rate as it shades a count: the cells are never summed", () => {
		expect(drawnBy(doneByStatusAndPriority, "heatmap").summary).toBe(
			"Heatmap of Done, 2 rows, 2 columns. Highest: done · high, 100%. No value: 1 cell.",
		);
	});
});

describe("a funnel tile", () => {
	it("takes each value of an answer with no field to group by as a step, and a step opens its own value", () => {
		const { drew, summary, rows } = drawnBy(steps, "funnel");
		expect(drew).toBe("funnel");
		// 25 of 100 went the whole way; the largest drop is 60 to 25, where 41.7% went on.
		expect(summary).toBe(
			"Funnel of Tasks, 3 steps. Overall: Started to Saved, 25% continue. Largest drop: Saw an offer to Saved, 41.7% continue.",
		);
		expect(rows).toEqual([
			["Started", 0],
			["Saw an offer", 0],
			["Saved", 0],
		]);
	});

	it("takes each group as a step, in the answer's order, when the answer is grouped", () => {
		expect(drawnBy(byStatus, "funnel").rows.map(([title]) => title)).toEqual([
			"open",
			"done",
			"blocked",
			"Other",
		]);
	});
});

describe("a bar tile that names what its bars are read against", () => {
	it("draws that entry as a tick on each bar and not as bars, and says it beside each value", () => {
		const { rows, notDrawn, against } = drawnBy(tasksAndHoursByStatus, "bar", { against: "m2" });
		expect(rows.map(([title]) => title)).toEqual(["done", "open"]);
		expect(notDrawn).toEqual([]);
		expect(against).toEqual([["vs Hours 30"], ["vs Hours 10"]]);
	});

	it("draws its bars alone, the other value left to the table, when it names none or one the answer lacks", () => {
		expect(drawnBy(tasksAndHoursByStatus, "bar").notDrawn).toEqual([HOURS.label]);
		const lacking = drawnBy(tasksAndHoursByStatus, "bar", { against: "gone" });
		expect([lacking.notDrawn, lacking.against]).toEqual([
			[HOURS.label],
			[[undefined], [undefined]],
		]);
	});

	it("draws no tick with no bar to stand on, nor for a value in another unit than the bars", () => {
		const alone = answer(
			[STATUS, TASKS],
			[
				["open", 4],
				["done", 9],
			],
		);
		const only = drawnBy(alone, "bar", { against: "m1" });
		expect([only.rows.map(([title]) => title), only.against]).toEqual([
			["done", "open"],
			[[undefined], [undefined]],
		]);
		const withRate = answer(
			[STATUS, TASKS, DONE],
			[
				["open", 4, 0.5],
				["done", 9, 1],
			],
		);
		const rate = drawnBy(withRate, "bar", { against: "m4" });
		expect([rate.notDrawn, rate.against]).toEqual([[DONE.label], [[undefined], [undefined]]]);
	});
});

describe("the chart tiles", () => {
	it.each(Object.entries(CHARTS_RENDERERS))(
		"say there is no data, never nothing, for an answer with no value to draw: %s",
		(kind, Tile) => {
			// SAFETY: the keys of `CHARTS_RENDERERS` are the kinds.
			const props = tileProps(answer([STATUS], [["open"]]), kind as Kind);
			const { container } = render(<Tile {...props} />);
			expect(container.querySelector(".dd-tile-state")?.textContent).toBe(ENGLISH.noData);
		},
	);

	it("are a renderer for each kind a chart tile draws", () => {
		expect(Object.keys(CHARTS_RENDERERS)).toEqual([
			"line",
			"bar",
			"area",
			"multiples",
			"heatmap",
			"funnel",
		]);
	});

	it.each([
		["heatmap", byStatusAndPriority, "Tasks, a heatmap of 6 points"],
		["funnel", steps, "Tasks, a funnel of 3 points"],
		["area", weeklyByStatus, "Tasks, an area chart of 2 points"],
		["multiples", weeklyByStatus, "Tasks, a small-multiples chart of 2 points"],
	] as const)("name a %s to a screen reader by what it is", (kind, of, caption) => {
		const Tile = CHARTS_RENDERERS[kind];
		render(<Tile {...tileProps(of, kind)} />);
		expect(screen.getByRole("table").querySelector("caption")?.textContent).toBe(caption);
	});
});
