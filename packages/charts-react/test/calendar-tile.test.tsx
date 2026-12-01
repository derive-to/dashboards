import type { HoverStop, Scene } from "@derive-to/dashboards-charts";
import type { ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, type TileRendererProps } from "@derive-to/dashboards-react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { CalendarTile, CHARTS_RENDERERS } from "../src/index";
import { selectOf } from "../src/tiles";
import {
	answer,
	HOURS,
	openOf,
	planOf,
	receipt,
	STATUS,
	sealedProps,
	TASKS,
	tileEnv,
	tileProps,
	WEEK,
} from "./answer-parts";
import { byStatus, weekly, weeklyByStatus } from "./answers";
import { fakeDrill, stubResizeObserver } from "./stubs";

// The calendar tile: one value by day, a square for each day. What it draws of the one shape it
// takes (a day's grain, one value, no split), the week's first day it reads off the answer's
// receipt, what it draws of every shape it cannot (the line tile's own lines over time; bars
// with no time axis), which row a click on a day opens, and the keyboard through the tile in
// both of the calendar's arrangements.

const SIZE = { width: 640, height: 320 };
const ENV = tileEnv(SIZE);

beforeAll(() => {
	stubResizeObserver(SIZE.width, SIZE.height);
});
afterEach(cleanup);

const DAY: ResultColumn = { ...WEEK, label: "Day", grain: "day" };

/** The date `i` days after Monday 2 November 2026, as a day's bucket is labelled. */
const dayOf = (i: number) => new Date(Date.UTC(2026, 10, 2 + i)).toISOString().slice(0, 10);

/** `count` days from Monday 2 November 2026, in UTC, as an answer's time axis. */
const daysAxis = (count: number) => ({
	grain: "day" as const,
	buckets: Array.from({ length: count }, (_v, i) => ({
		label: dayOf(i),
		from: `${dayOf(i)}T00:00:00.000000Z`,
		to: `${dayOf(i + 1)}T00:00:00.000000Z`,
	})),
});

/** A day's count of tasks: a few a day, none on some. */
const tasksOn = (i: number) => (i * 7) % 11;

/** What a daily answer is laid out by: the week's first day, and the days it has no row for. */
type Daily = { weekStart?: 0 | 1 | 6; skip?: readonly number[] };

/** Tasks a day over `count` days, one row a day but the ones skipped, with the week's first day in the receipt. */
function daily(count: number, at: Daily = {}): TileAnswer {
	const skip = new Set(at.skip ?? []);
	const rows = Array.from({ length: count }, (_v, i) => i)
		.filter((i) => !skip.has(i))
		.map((i) => [dayOf(i), tasksOn(i)]);
	const calendar = { ...receipt.calendar, weekStart: at.weekStart ?? 1 };
	return answer([DAY, TASKS], rows, { time: daysAxis(count), receipt: { ...receipt, calendar } });
}

/** Two weeks of days with two values each: tasks and hours. */
const dailyTasksAndHours = answer(
	[DAY, TASKS, HOURS],
	Array.from({ length: 14 }, (_v, i) => [dayOf(i), tasksOn(i), i]),
	{ time: daysAxis(14) },
);

/** Two weeks of days split by status. */
const dailyByStatus = answer(
	[DAY, STATUS, TASKS],
	Array.from({ length: 14 }, (_v, i) => [
		[dayOf(i), "open", tasksOn(i)],
		[dayOf(i), "done", i],
	]).flat(),
	{ time: daysAxis(14) },
);

/** A calendar tile's props for an answer, with a drill that records what it opens. */
function calendarProps(of: TileAnswer) {
	const drill = fakeDrill();
	return {
		...tileProps(of, "calendar", drill),
		drill,
		widget: { kind: "calendar", title: "Tasks", queries: {} },
	};
}

/** The scene a calendar tile draws of an answer. */
const sceneOf = (of: TileAnswer): Scene | undefined =>
	planOf(calendarProps(of), "calendar")?.draw(ENV);

/** The scene a calendar tile draws of an answer while one of its days is held. */
const heldSceneOf = (of: TileAnswer): Scene | undefined =>
	planOf(calendarProps(of), "calendar")?.draw(ENV, { held: true });

/** How many days a scene outlines as its busiest. */
const outlined = (scene: Scene | undefined) =>
	(scene?.nodes ?? []).filter((node) => node.part === "best").length;

/** A day's stop on a scene, by its date. */
const stopOn = (scene: Scene | undefined, day: string): HoverStop | undefined =>
	scene?.hover?.stops.find((stop) => stop.key === day);

/** Where a day's square is across the picture. */
const xOf = (scene: Scene | undefined, day: string) => stopOn(scene, day)?.x ?? Number.NaN;

/** What a calendar tile draws of an answer: the kind drawn, and what it leaves out. */
function drawnBy(of: TileAnswer) {
	const plan = planOf(calendarProps(of), "calendar");
	const footnote = plan?.draw(ENV).footnote;
	return { drew: plan?.drew, notDrawn: plan?.notDrawn, empty: plan?.empty, footnote };
}

/** The row each day's value opens, by the day: its first few. */
function opensOf(of: TileAnswer, days: number) {
	const plan = planOf(calendarProps(of), "calendar");
	const stops = (plan?.draw(ENV).hover?.stops ?? []).slice(0, days);
	return stops.map((stop) => [
		stop.key,
		...stop.items.map((item) => (plan === undefined ? "no plan" : openOf(plan, stop, item))),
	]);
}

/** Whether each of the first few days offers to open, under a tile's drill. */
function offered(props: TileRendererProps, days: number) {
	const plan = planOf(props, "calendar");
	const stops = (plan?.draw(ENV).hover?.stops ?? []).slice(0, days);
	const { selectable } = plan === undefined ? { selectable: undefined } : selectOf(props, plan);
	return stops.map((stop) => [
		stop.key,
		stop.items.some((item) => selectable?.(stop, item) === true),
	]);
}

/** The rows a calendar tile's drill opens after some keys and Enter. */
function openedByKeys(of: TileAnswer, keys: readonly string[]) {
	const props = calendarProps(of);
	render(<CalendarTile {...props} />);
	const chart = screen.getByRole("group");
	for (const key of keys) fireEvent.keyDown(chart, { key });
	fireEvent.keyDown(chart, { key: "Enter" });
	return props.drill.opened;
}

/** How a tile's chart box says what sizes it: `content` when it is as tall as its chart asks. */
const fitOf = (container: HTMLElement) =>
	container.querySelector<HTMLElement>(".dd-chart")?.dataset.fit;

describe("a calendar tile", () => {
	it("is a kind the charts draw", () => {
		expect(CHARTS_RENDERERS.calendar).toBe(CalendarTile);
	});

	it("draws one value by day as a calendar, a stop for each day", () => {
		const scene = sceneOf(daily(28));
		expect(drawnBy(daily(28))).toEqual({ drew: "calendar", notDrawn: [], empty: false });
		expect(scene?.summary).toContain("Calendar of Tasks by day");
		expect(scene?.hover?.stops.map((stop) => stop.key)).toEqual(
			Array.from({ length: 28 }, (_v, i) => dayOf(i)),
		);
	});

	it("starts the week on the day the answer's receipt says", () => {
		// Sunday 8 and Monday 9 November: a week from Monday puts the Sunday at the end of the
		// first row, right of the Monday under it; a week from Sunday puts the Sunday first.
		const monday = sceneOf(daily(28, { weekStart: 1 }));
		const sunday = sceneOf(daily(28, { weekStart: 0 }));
		const saturday = sceneOf(daily(28, { weekStart: 6 }));
		expect(xOf(monday, "2026-11-08")).toBeGreaterThan(xOf(monday, "2026-11-09"));
		expect(xOf(sunday, "2026-11-08")).toBeLessThan(xOf(sunday, "2026-11-09"));
		expect(xOf(saturday, "2026-11-07")).toBeLessThan(xOf(saturday, "2026-11-08"));
		expect(xOf(sunday, "2026-11-08")).toBe(xOf(saturday, "2026-11-07"));
	});

	it("opens a day's row, and nothing for a day the answer has no row for", () => {
		expect(opensOf(daily(14, { skip: [2] }), 4)).toEqual([
			["2026-11-02", { row: 0, entry: "m1" }],
			["2026-11-03", { row: 1, entry: "m1" }],
			["2026-11-04"],
			["2026-11-05", { row: 2, entry: "m1" }],
		]);
	});

	it("opens a day's row on a click, as the drill is asked to", () => {
		const props = calendarProps(daily(14));
		const day = stopOn(planOf(props, "calendar")?.draw(ENV), "2026-11-05")?.items[0];
		render(<CalendarTile {...props} />);
		fireEvent.click(screen.getByRole("group"), { clientX: day?.x, clientY: day?.y });
		expect(props.drill.opened).toEqual([[3, "m1"]]);
	});

	it("offers to open a day only where its row opens: never one the server sealed closed", () => {
		expect(offered(sealedProps(daily(14), "calendar", 1), 3)).toEqual([
			["2026-11-02", true],
			["2026-11-03", false],
			["2026-11-04", true],
		]);
	});

	it.each([
		["blocks of a month, a week down and a day across", 28, [14, 2]],
		["columns of a week, a day down and a week across", 120, [2, 14]],
	])("moves its keys to the square they point to, in %s", (_how, count, [down, across]) => {
		// The first key lights the first day; the next two move twice down, or twice across.
		const twice = (key: string) => openedByKeys(daily(count), ["ArrowRight", key, key]);
		expect(twice("ArrowDown")).toEqual([[down, "m1"]]);
		cleanup();
		expect(twice("ArrowRight")).toEqual([[across, "m1"]]);
	});

	it("draws days of several values as the line tile does, lines over time, and says a calendar needs one", () => {
		const { drew, footnote } = drawnBy(dailyTasksAndHours);
		expect(drew).toBe("line");
		expect(footnote).toBe("A calendar needs one value: it shades each day by it.");
	});

	it("draws days split by a field as the line tile does, lines over time, and says a calendar has no split", () => {
		const { drew, footnote } = drawnBy(dailyByStatus);
		expect(drew).toBe("line");
		expect(footnote).toBe("A calendar has no split: it shades each day by one value.");
	});

	it("draws another grain than a day as the line tile does, lines over time, and says a calendar needs days", () => {
		const said = "A calendar needs dates by day: a square for each.";
		expect([drawnBy(weekly).drew, drawnBy(weekly).footnote]).toEqual(["line", said]);
		expect([drawnBy(weeklyByStatus).drew, drawnBy(weeklyByStatus).footnote]).toEqual([
			"line",
			said,
		]);
	});

	it("names the picture it drew instead to a screen reader: a line chart", () => {
		const { container } = render(<CalendarTile {...calendarProps(weekly)} />);
		expect(container.querySelector("caption")?.textContent).toBe(
			ENGLISH.chartTable({ title: "Tasks", kind: "line", points: 2 }),
		);
	});

	it("draws values with no time axis as bars, as the line tile does, and says a calendar needs days", () => {
		const said = "A calendar needs dates by day: a square for each.";
		expect([drawnBy(byStatus).drew, drawnBy(byStatus).footnote]).toEqual(["bar", said]);
		const loose = drawnBy(answer([TASKS, HOURS], [[4, 10]]));
		expect(loose.drew).toBe("bar");
		expect(loose.footnote).toContain(said);
	});

	it("says it has no data when no day has a value, or every day of a count is zero", () => {
		const none = answer(
			[DAY, TASKS],
			[
				[dayOf(0), null],
				[dayOf(1), null],
			],
			{ time: daysAxis(2) },
		);
		const zeros = answer(
			[DAY, TASKS],
			[
				[dayOf(0), 0],
				[dayOf(1), 0],
			],
			{ time: daysAxis(2) },
		);
		expect([drawnBy(none).empty, drawnBy(zeros).empty]).toEqual([false, false]);
		expect(stopOn(sceneOf(none), dayOf(0))?.items).toEqual([]);
		expect(stopOn(sceneOf(zeros), dayOf(0))?.items[0]?.value).toBe("0");
	});

	it("keeps the local days of an empty query across a clock change", () => {
		const empty = answer([DAY, TASKS], [], {
			time: { grain: "day", buckets: [] },
			receipt: {
				...receipt,
				calendar: { ...receipt.calendar, timezone: "America/New_York" },
				range: { from: "2026-03-07T05:00:00Z", to: "2026-03-10T04:00:00Z" },
			},
		});
		const scene = sceneOf(empty);
		expect(scene?.hover?.stops.map((s) => s.key)).toEqual([
			"2026-03-07",
			"2026-03-08",
			"2026-03-09",
		]);
		expect(scene?.summary).toContain("No value: 3 days");
	});

	it("shows the receipt's full date range when only interior days have rows", () => {
		const given = daily(7, { skip: [0, 1, 3, 5, 6] });
		const sparse = daysAxis(7).buckets.filter((b) => given.rows.some((r) => r[0] === b.label));
		const scene = sceneOf({
			...given,
			time: { grain: "day", buckets: sparse },
			receipt: {
				...given.receipt,
				range: { from: `${dayOf(0)}T00:00:00Z`, to: `${dayOf(7)}T00:00:00Z` },
			},
		});
		expect(scene?.hover?.stops.map((s) => s.key)).toEqual(daysAxis(7).buckets.map((b) => b.label));
		expect(scene?.summary).toContain("No value: 5 days");
	});

	it("fills whatever height it is given, on a dashboard that sizes tiles by what they hold too", () => {
		expect(fitOf(render(<CalendarTile {...calendarProps(daily(28))} fit />).container)).toBe(
			undefined,
		);
	});

	it("names its picture to a screen reader as a calendar", () => {
		const { container } = render(<CalendarTile {...calendarProps(daily(28))} />);
		expect(container.querySelector("caption")?.textContent).toBe(
			ENGLISH.chartTable({ title: "Tasks", kind: "calendar", points: 28 }),
		);
	});
});

describe("a calendar tile with one of its days held", () => {
	it("leaves out the outline of its busiest day: the day a reader opened is the one outlined", () => {
		expect(outlined(sceneOf(daily(14)))).toBeGreaterThan(0);
		expect(outlined(heldSceneOf(daily(14)))).toBe(0);
	});
});
