import { areaChart, columnChart, lineChart } from "@derive-to/dashboards-charts";
import type { Note } from "@derive-to/dashboards-core";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LineTile } from "../src/index";
import { answer, planOf, TASKS, tileEnv, tileProps, WEEK } from "./answer-parts";
import { weekly } from "./answers";
import { stubResizeObserver } from "./stubs";

// A chart over time (line, area, columns) marks its notes and the points that stand out, and only when notes are on: a
// point note at its bucket, an agent's note said to be one, a note at another grain left off, and
// no mark at all when the host has notes off.

vi.mock("@derive-to/dashboards-charts", async (importOriginal) => {
	const charts = await importOriginal<typeof import("@derive-to/dashboards-charts")>();
	return {
		...charts,
		lineChart: vi.fn<typeof charts.lineChart>(charts.lineChart),
		areaChart: vi.fn<typeof charts.areaChart>(charts.areaChart),
		columnChart: vi.fn<typeof charts.columnChart>(charts.columnChart),
	};
});
beforeEach(() => {
	vi.mocked(lineChart).mockClear();
	vi.mocked(areaChart).mockClear();
	vi.mocked(columnChart).mockClear();
});
afterEach(cleanup);

const ENV = tileEnv({ width: 480, height: 280 });

const note = (bucket: string, text: string, more: Partial<Note> = {}): Note => ({
	id: text,
	dashboardId: "d",
	widgetId: "w",
	at: { point: { grain: "week", bucket } },
	text,
	author: { id: "u1", kind: "user" },
	updatedAt: "2026-11-20T00:00:00Z",
	...more,
});

/** Eight weeks of tasks, steady but for the last, which stands far out. */
const weeks = [10, 11, 9, 10, 12, 10, 11, 95].map((value, i) => {
	const from = new Date(Date.UTC(2026, 8, 7 + i * 7));
	const to = new Date(Date.UTC(2026, 8, 14 + i * 7));
	return {
		label: from.toISOString().slice(0, 10),
		from: from.toISOString(),
		to: to.toISOString(),
		value,
	};
});
const spiky = answer(
	[WEEK, TASKS],
	weeks.map((w) => [w.label, w.value]),
	{ time: { grain: "week", buckets: weeks.map(({ value: _v, ...bucket }) => bucket) } },
);

/** Ten weeks, steady but for two weeks in a row that stand far out the same way. */
const twoWeeks = [10, 11, 9, 10, 12, 10, 11, 95, 97, 10].map((value, i) => {
	const from = new Date(Date.UTC(2026, 8, 7 + i * 7));
	const to = new Date(Date.UTC(2026, 8, 14 + i * 7));
	return {
		label: from.toISOString().slice(0, 10),
		from: from.toISOString(),
		to: to.toISOString(),
		value,
	};
});
const twoSpikes = answer(
	[WEEK, TASKS],
	twoWeeks.map((w) => [w.label, w.value]),
	{ time: { grain: "week", buckets: twoWeeks.map(({ value: _v, ...bucket }) => bucket) } },
);

/** The events a line tile asked its chart for. */
function eventsOf(props: ReturnType<typeof tileProps>) {
	planOf(props, "line")?.draw(ENV);
	return vi.mocked(lineChart).mock.lastCall?.[1].events;
}

describe("a line tile with notes", () => {
	it("marks a point note at its bucket, and says an agent wrote one", () => {
		const events = eventsOf(
			tileProps(weekly, "line", undefined, {
				notes: [
					note("2026-11-09", "Launch week"),
					note("2026-11-16", "Outage", { author: { id: "bot", kind: "agent", for: "u1" } }),
				],
			}),
		);
		expect(events?.map((e) => e.label)).toEqual(["Launch week", "Agent: Outage"]);
	});

	it("leaves off a note at another grain and one on a bucket it does not draw", () => {
		const daily = note("2026-11-09", "A day's note", {
			at: { point: { grain: "day", bucket: "2026-11-09" } },
		});
		const events = eventsOf(
			tileProps(weekly, "line", undefined, { notes: [daily, note("2025-01-06", "Old")] }),
		);
		expect(events).toBeUndefined();
	});

	it("marks a point that stands out, once notes are on", () => {
		expect(eventsOf(tileProps(spiky, "line", undefined, { notes: [] }))).toEqual([
			expect.objectContaining({ label: "Unusually high" }),
		]);
	});

	it("marks nothing with notes off, not even a point that stands out", () => {
		expect(eventsOf(tileProps(spiky, "line"))).toBeUndefined();
	});
});

describe("an area or bar tile over time with notes", () => {
	const notes = [note("2026-11-09", "Launch week")];

	it("an area tile marks a note as a line tile does", () => {
		planOf(tileProps(weekly, "area", undefined, { notes }), "area")?.draw(ENV);
		expect(vi.mocked(areaChart).mock.lastCall?.[1].events?.map((e) => e.label)).toEqual([
			"Launch week",
		]);
	});

	it("a bar tile over time marks a note on its columns", () => {
		planOf(tileProps(weekly, "bar", undefined, { notes }), "bar")?.draw(ENV);
		expect(vi.mocked(columnChart).mock.lastCall?.[1].events?.map((e) => e.label)).toEqual([
			"Launch week",
		]);
	});

	it("marks a point that stands out on area and bar tiles", () => {
		planOf(tileProps(spiky, "area", undefined, { notes: [] }), "area")?.draw(ENV);
		planOf(tileProps(spiky, "bar", undefined, { notes: [] }), "bar")?.draw(ENV);
		const unusual = [expect.objectContaining({ label: "Unusually high" })];
		expect(vi.mocked(areaChart).mock.lastCall?.[1].events).toEqual(unusual);
		expect(vi.mocked(columnChart).mock.lastCall?.[1].events).toEqual(unusual);
	});

	it("asks neither for marks with notes off", () => {
		planOf(tileProps(spiky, "area"), "area")?.draw(ENV);
		planOf(tileProps(spiky, "bar"), "bar")?.draw(ENV);
		expect(vi.mocked(areaChart).mock.lastCall?.[1]).not.toHaveProperty("events");
		expect(vi.mocked(columnChart).mock.lastCall?.[1]).not.toHaveProperty("events");
	});
});

describe("notes on a tile drawn on the page", () => {
	it("reach its chart: the tile hands its notes to the plan", () => {
		stubResizeObserver(480, 240);
		render(
			<LineTile
				{...tileProps(weekly, "line", undefined, { notes: [note("2026-11-09", "Launch week")] })}
			/>,
		);
		expect(vi.mocked(lineChart).mock.lastCall?.[1].events?.map((e) => e.label)).toEqual([
			"Launch week",
		]);
	});

	it("shades a span from where the chart starts when the span began before it, to the end of the week it ends in", () => {
		const span = note("", "Migration", {
			at: { range: { from: "2025-01-01", to: "2026-11-10" } },
		});
		const event = eventsOf(tileProps(weekly, "line", undefined, { notes: [span] }))?.[0];
		expect(event?.label).toBe("Migration");
		// Its last day (Nov 9) is in the week of Nov 9, which the band covers whole.
		expect(event?.to).toBe(Date.parse("2026-11-16"));
		expect(event?.at).toBeLessThan(Date.parse("2026-11-10"));
		expect(event?.at).toBeGreaterThan(Date.parse("2025-01-01"));
	});

	it("says neighbouring weeks that stand out the same way once, as one span over both", () => {
		const events = eventsOf(tileProps(twoSpikes, "line", undefined, { notes: [] }));
		expect(events).toEqual([
			{
				// The weeks of Oct 26 and Nov 2, whole.
				at: Date.parse("2026-10-26"),
				to: Date.parse("2026-11-09"),
				label: "Unusually high",
			},
		]);
	});

	it("leaves the points that stand out unmarked on a tile that says so", () => {
		const props = tileProps(spiky, "line", undefined, { notes: [] });
		const quiet = { ...props, widget: { ...props.widget, display: { unusual: false } } };
		expect(eventsOf(quiet)).toBeUndefined();
	});
});
