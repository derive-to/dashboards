import type { ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { NumberTile } from "../src/index";
import { answer, tileProps, WEEK } from "./answer-parts";
import { stubResizeObserver } from "./stubs";

// A number tile with a target (`display.target`) draws a ring beside its number, in the slot
// the small trend has: a stat says one thing well, so the trend gives way. Under the number a
// line says how much of the target is reached. Where nothing fills (an average, a target of
// zero or less, no value) there is no ring: the trend stays, and the line says over or under
// where that is true to say. Past a limit (a measure better lower) the ring's arc takes the
// bad colour.

/** The course's box, as the dashboards' theme sizes it beside a number. */
const BOX = { width: 175, height: 44 };

beforeAll(() => {
	stubResizeObserver(BOX.width, BOX.height);
});
afterEach(cleanup);

const SIGNUPS: ResultColumn = {
	id: "m1",
	role: "measure",
	label: "Signups",
	type: "int",
	additive: true,
};
const GOAL: ResultColumn = { id: "c1", role: "calc", label: "Goal", type: "number" };
const SPEND: ResultColumn = { ...SIGNUPS, label: "Spend", type: "decimal", better: "lower" };
const BUDGET: ResultColumn = { ...GOAL, label: "Budget" };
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
	...GOAL,
	label: "Target",
	type: "float",
	format: "duration",
	unit: "second",
};

/** Four weeks from November 2, 2026, the last still running. */
const WEEKS = Array.from({ length: 4 }, (_w, i) => {
	const day = (n: number) => new Date(Date.UTC(2026, 10, 2 + n * 7)).toISOString().slice(0, 10);
	return {
		label: day(i),
		from: `${day(i)}T00:00:00.000000Z`,
		to: `${day(i + 1)}T00:00:00.000000Z`,
		...(i === 3 ? { partial: "end" as const } : {}),
	};
});

/** A value and its target by week, with the whole range's two figures. */
function byWeek(value: ResultColumn, target: ResultColumn, whole: [unknown, unknown]): TileAnswer {
	return answer(
		[WEEK, value, target],
		WEEKS.map((week, i) => [week.label, 80 + i * 10, whole[1]] as never),
		{ time: { grain: "week", buckets: WEEKS }, whole: { rows: [whole] } },
	);
}

/** One row of a value and its target, with no time. */
const once = (value: ResultColumn, target: ResultColumn, cells: [unknown, unknown]) =>
	answer([value, target], [cells as never]);

/** What a widget with a target has: its query's calc as the target. */
const TARGETED = { target: "c1" };

/** A number widget with a display. */
const widget = (display: Record<string, unknown>) => ({
	kind: "number" as const,
	title: "Signups",
	queries: {},
	display,
});

/** How many of a part the course's slot holds: none when there is no slot. */
const count = (slot: Element | null, selector: string) =>
	slot === null ? 0 : slot.querySelectorAll(selector).length;

/** What a number tile draws for an answer and a display: its ring, its course, its line. */
function draw(given: TileAnswer, display: Record<string, unknown>) {
	render(<NumberTile {...tileProps(given, "line", undefined, { widget: widget(display) })} />);
	const slot = document.querySelector(".dd-number-course");
	return {
		ring: document.querySelector<HTMLElement>(".dd-number")?.dataset["ring"] === "true",
		track: count(slot, 'path[data-part="band"]'),
		arc: slot?.querySelector<SVGPathElement>('path[data-part="bar"]'),
		columns: count(slot, 'rect[data-part="bar"], path[data-part="bar"]'),
		lines: count(slot, 'path[data-part="line"]'),
		table: String(slot?.querySelector("table")?.textContent),
		line: document.querySelector(".dd-number-target")?.textContent,
	};
}

describe("a number tile with a target", () => {
	it("draws a ring in the trend's place, and the trend gives way", () => {
		const drawn = draw(byWeek(SIGNUPS, GOAL, [362, 500]), TARGETED);
		expect(drawn.ring).toBe(true);
		expect(drawn.track).toBe(1);
		expect(drawn.arc).toBeTruthy();
		// One arc, no columns of weeks: the trend is not drawn.
		expect(drawn.columns).toBe(1);
		expect(drawn.line).toBe("72.4% of Goal 500");
	});

	it("reads both figures from the whole range, never a week", () => {
		expect(draw(byWeek(SIGNUPS, GOAL, [560, 500]), TARGETED).line).toBe("112% of Goal 500");
	});

	it("draws a ring with no time at all, where there is no trend to give way", () => {
		const drawn = draw(once(SIGNUPS, GOAL, [362, 500]), TARGETED);
		expect([drawn.ring, drawn.track, drawn.line]).toEqual([true, 1, "72.4% of Goal 500"]);
	});

	it("draws the arc in the chart's colour under a limit, and the bad colour past it", () => {
		const under = draw(once(SPEND, BUDGET, [28_800, 40_000]), TARGETED);
		expect(under.arc?.getAttribute("fill")).not.toMatch(/danger/u);
		expect(under.line).toBe("72% of Budget 40,000");
		cleanup();
		const over = draw(once(SPEND, BUDGET, [44_800, 40_000]), TARGETED);
		expect(over.arc?.getAttribute("fill")).toMatch(/--dd-danger/u);
		expect(over.line).toBe("112% of Budget 40,000, over");
	});

	it.each([
		["a value that fills toward nothing", RESPONSE, TARGET, [16_200, 14_400], "Over Target 4h"],
		["a target of zero", SIGNUPS, GOAL, [362, 0], "Over Goal 0"],
		["a target below zero", SIGNUPS, GOAL, [362, -10], "Over Goal −10"],
		["no target", SIGNUPS, GOAL, [362, null], undefined],
	] as const)("with %s draws no ring and keeps the trend", (_n, value, target, whole, said) => {
		const drawn = draw(byWeek(value, target, [...whole]), TARGETED);
		expect(drawn.ring).toBe(false);
		expect(drawn.track).toBe(0);
		// The trend's four weeks stand in the slot.
		expect(drawn.columns + drawn.lines).toBeGreaterThan(0);
		expect(drawn.line).toBe(said);
	});

	it("says the ring in its hidden table, the target named by its own label", () => {
		const said = draw(once(SPEND, BUDGET, [28_800, 40_000]), TARGETED).table;
		expect(said).toMatch(/Spend/u);
		expect(said).toMatch(/Budget/u);
		expect(said).toMatch(/72%/u);
	});
});
