import type { ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { CHARTS_RENDERERS, NumberTile } from "../src/index";
import { coursePlan } from "../src/kinds/number";
import { answer, DONE, TASKS, tileEnv, tileProps, WEEK } from "./answer-parts";
import { fakeDrill, stubResizeObserver } from "./stubs";

// A number tile over time carries the course of the value it shows large beside it: thirteen
// weekly columns for a count, a line for a rate, inside the dashboards' own course box. With no
// whole range beside its buckets, or no buckets, it is the dashboards' plain number. A column
// opens that week's rows, as a column of a bar tile does.

/** The course's box, as the dashboards' theme sizes it beside a number. */
const BOX = { width: 175, height: 44 };

beforeAll(() => {
	stubResizeObserver(BOX.width, BOX.height);
});
afterEach(cleanup);

/** Thirteen weeks from August 17, 2026, the last still running, as a server sends them. */
const WEEKS = Array.from({ length: 13 }, (_w, i) => {
	const day = (n: number) => new Date(Date.UTC(2026, 7, 17 + n * 7)).toISOString().slice(0, 10);
	return {
		label: day(i),
		from: `${day(i)}T00:00:00.000000Z`,
		to: `${day(i + 1)}T00:00:00.000000Z`,
		...(i === 12 ? { partial: "end" as const } : {}),
	};
});
const SHOWN = [372, 341, 389, 366, 395, 361, 377, 405, 399, 408, 352, 405, 380];
const RATE = [0.24, 0.26, 0.23, 0.25, 0.27, 0.24, 0.24, 0.23, 0.25, 0.28, 0.25, 0.26, 0.27];

/** A number of one measure by week, with its whole: what a number tile over time is sent. */
function byWeek(measure: ResultColumn, values: readonly number[], whole: number): TileAnswer {
	return answer(
		[WEEK, measure],
		WEEKS.map((week, i) => [week.label, values[i] ?? null]),
		{ time: { grain: "week", buckets: WEEKS }, whole: { rows: [[whole]] } },
	);
}

const course = () => document.querySelector(".dd-number-course");
/** What the course draws: its columns, its lines. */
const marks = () => ({
	columns: course()?.querySelectorAll('[data-part="bar"]').length ?? 0,
	lines: course()?.querySelectorAll('path[data-part="line"]').length ?? 0,
});

describe("a number tile over time", () => {
	it.each([
		["a count", byWeek(TASKS, SHOWN, 4874), { columns: 13, lines: 0 }],
		["a rate", byWeek(DONE, RATE, 0.252), { columns: 0, lines: 2 }],
	])("draws the course of %s beside its number", (_name, given, drawn) => {
		render(<NumberTile {...tileProps(given, "line", undefined, { widget: number })} />);
		expect(marks()).toEqual(drawn);
	});

	it.each([
		["no whole", withoutWhole(byWeek(TASKS, SHOWN, 4874))],
		[
			"no buckets",
			{ ...byWeek(TASKS, [], 0), rows: [], time: { grain: "week" as const, buckets: [] } },
		],
	])("with %s is the plain number, with no course", (_name, given) => {
		render(<NumberTile {...tileProps(given, "line", undefined, { widget: number })} />);
		expect(course()).toBeNull();
		expect(document.querySelector(".dd-number-value")).not.toBeNull();
	});

	it("draws its course in the widget's own colour for the measure, as a chart of it would be", () => {
		const tint = "rgb(10, 20, 30)";
		const widget = { ...number, display: { colors: { [TASKS.label]: tint } } };
		render(
			<NumberTile {...tileProps(byWeek(TASKS, SHOWN, 4874), "line", undefined, { widget })} />,
		);
		const bars = document.querySelectorAll('.dd-number-course [data-part="bar"]');
		const fills = [...bars].map((bar) => bar.getAttribute("fill"));
		expect(new Set(fills)).toEqual(new Set([tint]));
	});

	it("opens a week's rows from its column", () => {
		const drill = fakeDrill();
		const given = byWeek(TASKS, SHOWN, 4874);
		render(<NumberTile {...props(given, drill)} />);
		const chart = screen.getByRole("group");
		// The fourth week's value, where the course draws it in its box.
		const { x, y } = spotOf(props(given, drill), 3);
		fireEvent.pointerMove(chart, { clientX: x, clientY: y });
		fireEvent.click(chart, { clientX: x, clientY: y });
		expect(drill.opened).toEqual([[3, TASKS.id]]);
	});

	it("is the tile the charts draw a number with", () => {
		expect(CHARTS_RENDERERS.number).toBe(NumberTile);
	});
});

/** A number widget. */
const number = { kind: "number" as const, title: "Tasks", queries: {} };

/** A number tile's props for an answer, with a drill to open rows with. */
const props = (given: TileAnswer, drill: ReturnType<typeof fakeDrill>) =>
	tileProps(given, "line", drill, { widget: number });

/** An answer with no whole range beside its buckets. */
function withoutWhole(given: TileAnswer): TileAnswer {
	const { whole: _whole, ...rest } = given;
	return rest;
}

/** Where the course draws a bucket's value in its box, by the bucket's place; off the box when it draws none. */
function spotOf(given: ReturnType<typeof props>, bucket: number): { x: number; y: number } {
	const stops = coursePlan(given)?.draw(tileEnv(BOX)).hover?.stops ?? [];
	return stops[bucket]?.items[0] ?? { x: -1, y: -1 };
}
