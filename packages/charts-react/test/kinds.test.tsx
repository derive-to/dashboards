import type { HoverStop } from "@derive-to/dashboards-charts";
import type { TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH } from "@derive-to/dashboards-react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { CHARTS_RENDERERS } from "../src/index";
import {
	answer,
	DONE,
	HOURS,
	type Kind,
	planOf,
	rowOf,
	STATUS,
	TASKS,
	tileEnv,
	tileProps,
} from "./answer-parts";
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

/** The words a heatmap tile writes over its cells: the titles and the columns' names. */
const columnWords = (of: TileAnswer) =>
	(planFor(of, "heatmap")?.draw(ENV).nodes ?? []).flatMap((node) =>
		node.kind === "text" && node.part === "column" ? [node.text] : [],
	);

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
			"Stacked area chart of Tasks, 2 series, Week of Nov 9 to Week of Nov 16. open went from 7 to 3 so far; Other went from 2 to 1 so far.",
		);
		// A stop is a week, and its first value the top of the stack, Other's: rows 1 and 3 of the answer.
		expect(rows).toEqual([
			["Week of Nov 9", 1],
			["Week of Nov 16", 3],
		]);
	});

	it("draws each band as its share of the whole when its widget asks: 7 of 9 is 78%", () => {
		expect(drawnBy(weeklyByStatus, "area", { share: true }).summary).toBe(
			"Stacked area chart of Tasks, share of total, 2 series, Week of Nov 9 to Week of Nov 16. open went from 77.78% to 75% so far; Other went from 22.22% to 25% so far.",
		);
	});
});

describe("a multiples tile", () => {
	it("draws a small chart for each series, and each of its values opens its own row", () => {
		const { drew, summary, rows } = drawnBy(weeklyByStatus, "multiples");
		expect(drew).toBe("multiples");
		expect(summary).toBe(
			"Small multiples of Tasks, 2 series, Week of Nov 9 to Week of Nov 16. open went from 7 to 3 so far; Other went from 2 to 1 so far.",
		);
		// open's two weeks are rows 0 and 2 of the answer, Other's rows 1 and 3.
		expect(rows).toEqual([
			["Week of Nov 9", 0],
			["Week of Nov 16", 2],
			["Week of Nov 9", 1],
			["Week of Nov 16", 3],
		]);
	});
});

describe("a heatmap tile", () => {
	it("draws one value by two fields, the first down and the second across, each cell its own row", () => {
		const { drew, summary, rows } = drawnBy(byStatusAndPriority, "heatmap");
		expect(drew).toBe("heatmap");
		expect(summary).toBe(
			"Heatmap of Tasks, 3 rows, 2 columns. Highest: done · high, 5. Lowest: open · high, 2. No value: 3 cells.",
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
		expect(summary).toBe(
			"Heatmap of Tasks, 2 rows, 2 columns. Highest: open · Week of Nov 9, 7. Lowest: Other · Week of Nov 16, 1.",
		);
		expect(rows).toEqual([
			["open · Week of Nov 9", 0],
			["open · Week of Nov 16", 2],
			["Other · Week of Nov 9", 1],
			["Other · Week of Nov 16", 3],
		]);
	});

	it("draws the first of several values, and names the rest under the chart", () => {
		const { summary, notDrawn } = drawnBy(tasksAndHoursByStatus, "heatmap");
		expect(summary).toBe(
			"Heatmap of Tasks, 2 rows, 1 column. Highest: done · Tasks, 9. Lowest: open · Tasks, 4.",
		);
		expect(notDrawn).toEqual(["Hours"]);
	});

	it("names the field across over its columns, and over dates no word", () => {
		expect(columnWords(byStatusAndPriority)).toEqual(["Priority", "Status", "high", "low"]);
		expect(columnWords(weeklyByStatus)).toEqual(["Status", "Week of Nov 9", "Week of Nov 16"]);
	});

	it("shades a rate as it shades a count: the cells are never summed", () => {
		expect(drawnBy(doneByStatusAndPriority, "heatmap").summary).toBe(
			"Heatmap of Done, 2 rows, 2 columns. Highest: done · high, 100%. Lowest: open · high, 25%. No value: 1 cell.",
		);
	});
});

describe("a funnel tile", () => {
	it("takes each value of an answer with no field to group by as a step, and a step opens its own value", () => {
		const { drew, summary, rows } = drawnBy(steps, "funnel");
		expect(drew).toBe("funnel");
		// 25 of 100 went the whole way; the largest drop is 60 to 25, where 42% went on.
		expect(summary).toBe(
			"Funnel of Tasks, 3 steps. Overall: Started to Saved, 25% continue. Largest drop: Saw an offer to Saved, 41.67% continue.",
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

	it("draws a value that does not add up as bars by size, said so, never a funnel of shares", () => {
		const rates = answer(
			[STATUS, DONE],
			[
				["open", 0.2],
				["done", 0.9],
				["blocked", 0.5],
			],
		);
		const plan = planOf(tileProps(rates, "funnel"), "funnel");
		const scene = plan?.draw(ENV);
		expect(plan?.drew).toBe("bar");
		expect(scene?.hover?.stops.map((stop) => stop.title)).toEqual(["done", "blocked", "open"]);
		expect(scene?.footnote).toContain("A funnel needs counts that narrow step by step");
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

// The number is the dashboards' own tile with a course beside it: with no value it writes its
// dash, as it does without the kit (`number.test.tsx` holds what it draws then).
const { number: _number, ...CHART_TILES } = CHARTS_RENDERERS;

describe("the chart tiles", () => {
	it.each(Object.entries(CHART_TILES))(
		"say there is no data, never nothing, for an answer with no value to draw: %s",
		(kind, Tile) => {
			// SAFETY: the keys of `CHARTS_RENDERERS` are the kinds.
			const props = tileProps(answer([STATUS], [["open"]]), kind as Kind);
			const { container } = render(<Tile {...props} />);
			expect(container.querySelector(".dd-tile-state")?.textContent).toBe(ENGLISH.noData);
		},
	);
});
