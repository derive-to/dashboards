import type { TileResult } from "@derive-to/dashboards-core";
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
	datesKey,
	datesShown,
	EVERY_DATE,
	gridSpan,
	sharedSpan,
	sharedWidget,
	useDatesKept,
} from "../src/dates-shown";
import { ENGLISH } from "../src/messages";
import type { Stale } from "../src/tile-store";
import { receipt } from "./fake";

// The dates the date control says are those of the answers to the picks as they are now. A tile
// still waiting holds its last answer, which is of the picks before: said beside a new pick,
// its dates would be the old pick's. And until answers come, the tiles have not yet said
// whether they share dates, so the control must not say they share none.

/** Every tile shows the answer to the picks as they are. */
const NONE: ReadonlyMap<string, Stale> = new Map();

const format = { locale: "en-US", messages: ENGLISH };
const answered = (widgetId: string, from: string, to: string): TileResult => ({
	widgetId,
	columns: [],
	rows: [],
	status: "complete",
	receipt: { ...receipt, range: { from, to } },
});
/** A tile that read every date: a lifetime figure, whose answer covers no range. */
const everyDate = (widgetId: string): TileResult => ({
	widgetId,
	columns: [],
	rows: [],
	status: "complete",
	receipt,
});
const AUGUST = ["2026-08-23T00:00:00Z", "2026-11-21T00:00:00Z"] as const;
const OCTOBER = ["2026-10-22T00:00:00Z", "2026-11-21T00:00:00Z"] as const;
const both = (range: readonly [string, string]) =>
	new Map([
		["a", answered("a", ...range)],
		["b", answered("b", ...range)],
	]);

describe("the dates a dashboard says it is showing", () => {
	it("are the dates most of its tiles cover", () => {
		expect(
			datesShown({ results: both(AUGUST), pending: new Set(), notUpdated: NONE }, format),
		).toBe("Aug 23 to Nov 20");
	});

	it("are not known while its tiles wait for the answers to a new pick: not the dates of the pick before", () => {
		const waiting = { results: both(AUGUST), pending: new Set(["a", "b"]), notUpdated: NONE };
		expect(datesShown(waiting, format)).toBeNull();
	});

	it("are not known before any tile has answered: not that the tiles share none", () => {
		expect(
			datesShown({ results: new Map(), pending: new Set(["a", "b"]), notUpdated: NONE }, format),
		).toBeNull();
	});

	it("are not known while the tiles still waiting could outvote the ones that have answered", () => {
		// One of five has answered: the other four may read other dates, or every date.
		const one = new Map([["a", answered("a", ...OCTOBER)]]);
		const early = { results: one, pending: new Set(["b", "c", "d", "e"]), notUpdated: NONE };
		expect(datesShown(early, format)).toBeNull();
	});

	it("are said as soon as most of the tiles have answered alike, whatever the rest say", () => {
		const most = new Map([
			["a", answered("a", ...OCTOBER)],
			["b", answered("b", ...OCTOBER)],
			["c", answered("c", ...OCTOBER)],
		]);
		expect(
			datesShown({ results: most, pending: new Set(["d", "e"]), notUpdated: NONE }, format),
		).toBe("Oct 22 to Nov 20");
	});

	it("are every date, said as All time, when most of its tiles read every date", () => {
		// Three lifetime figures and a table of all time, beside a chart of the last month.
		const lifetime = new Map<string, TileResult>([
			["a", everyDate("a")],
			["b", everyDate("b")],
			["c", everyDate("c")],
			["d", answered("d", ...OCTOBER)],
		]);
		expect(sharedSpan(lifetime)).toBe(EVERY_DATE);
		expect(
			sharedWidget({ results: lifetime, pending: new Set(), notUpdated: NONE }),
		).toBeUndefined();
		expect(datesShown({ results: lifetime, pending: new Set(), notUpdated: NONE }, format)).toBe(
			"All time",
		);
	});

	it("are not every date while half the tiles or more cover dates of their own", () => {
		const half = new Map<string, TileResult>([
			["a", everyDate("a")],
			["b", answered("b", ...OCTOBER)],
		]);
		expect(sharedSpan(half)).toBeUndefined();
		expect(
			datesShown({ results: half, pending: new Set(), notUpdated: NONE }, format),
		).toBeUndefined();
	});

	it("are none once every tile has answered and they share none", () => {
		const apart = new Map([
			["a", answered("a", ...AUGUST)],
			["b", answered("b", ...OCTOBER)],
		]);
		expect(
			datesShown({ results: apart, pending: new Set(), notUpdated: NONE }, format),
		).toBeUndefined();
	});
});

/** What the control is asked to say, and of which question. */
type Asked = { dates: string | null | undefined; at: string };

/** The dates kept across draws, starting from `first`. */
const kept = (first: Asked) =>
	renderHook(({ dates, at }: Asked) => useDatesKept(dates, at), { initialProps: first });

describe("the dates shown, while tiles wait", () => {
	const week = { last: 7, unit: "day", includeCurrent: true } as const;
	const status = { op: "equals", values: ["done"] } as const;

	it("are kept through a filter's pick, which asks every tile again for the same dates", () => {
		const { result, rerender } = kept({
			dates: "Nov 14 to Nov 20",
			at: datesKey("main", { range: week }),
		});
		// The same tab and the same dates picked, with a filter beside them: the same question.
		rerender({ dates: null, at: datesKey("main", { range: week, status }) });
		expect(result.current).toBe("Nov 14 to Nov 20");
	});

	it("are not kept for other dates picked, nor for another tab", () => {
		const { result, rerender } = kept({ dates: "Nov 14 to Nov 20", at: datesKey("main", {}) });
		rerender({ dates: null, at: datesKey("main", { range: week }) });
		expect(result.current).toBeNull();
		rerender({ dates: null, at: datesKey("other", {}) });
		expect(result.current).toBeNull();
	});

	it("keep that the tiles share none, which is known too", () => {
		const at = datesKey("main", {});
		const { result, rerender } = kept({ dates: undefined, at });
		rerender({ dates: null, at });
		expect(result.current).toBeUndefined();
	});
});

describe("the dates of tiles whose answer to a new pick did not come", () => {
	const stale = (...widgets: string[]) =>
		new Map(widgets.map((widget): [string, Stale] => [widget, "failed"]));
	const AUGUST_KEY = AUGUST.join("|");

	it("are not said for the pick when no tile is up to date, and each tile then says its own", () => {
		const results = both(AUGUST);
		const notUpdated = stale("a", "b");
		expect(datesShown({ results, pending: new Set(), notUpdated }, format)).toBeNull();
		expect(gridSpan(results, { notUpdated, said: false })).toBeUndefined();
	});

	it("are left to the dashboard while it still says them: a filter's pick changes no dates", () => {
		const notUpdated = stale("a", "b");
		expect(gridSpan(both(AUGUST), { notUpdated, said: true })).toBe(AUGUST_KEY);
	});

	it("are those of the tiles that are up to date, however many are not", () => {
		const results = new Map([
			["a", answered("a", ...AUGUST)],
			["b", answered("b", ...OCTOBER)],
			["c", answered("c", ...OCTOBER)],
		]);
		const notUpdated = stale("b", "c");
		expect(datesShown({ results, pending: new Set(), notUpdated }, format)).toBe(
			"Aug 23 to Nov 20",
		);
		expect(gridSpan(results, { notUpdated, said: true })).toBe(AUGUST_KEY);
	});
});
