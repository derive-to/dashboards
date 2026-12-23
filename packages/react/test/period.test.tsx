import type { Picks, TileResult } from "@derive-to/dashboards-core";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { EVERY_DATE } from "../src/dates-shown";
import { DashboardsProvider } from "../src/index";
import { ScopeContext } from "../src/scope";
import { Span } from "../src/Tile";
import { fakeClient, receipt } from "./fake";

const march = "2026-03-01T00:00:00-05:00";
it.each([
	["2025-06-01T04:00:00Z", "2026-11-20T05:00:00Z", "Jun 1, 2025 to Nov 19, 2026"],
	["2025-12-31T23:50:00-05:00", "2026-01-01T05:00:00Z", "Dec 31, 11:50 PM to 12:00 AM"],
	["2026-12-23T15:20:00Z", "2026-12-23T16:20:30Z", "Dec 23, 10:20 AM to 11:20 AM"],
	["2026-12-24T04:30:00Z", "2026-12-24T05:30:00Z", "Dec 23, 11:30 PM to Dec 24, 12:30 AM"],
	// A day so far, and the 23 hours of a day the clocks go forward on, are days.
	["2026-12-23T05:00:00Z", "2026-12-23T16:20:00Z", "Dec 23"],
	["2026-03-08T05:00:00Z", "2026-03-09T04:00:00Z", "Mar 8"],
	[march, "2026-03-09T00:00:00-04:00", "Mar 1 to Mar 8"],
	[march, "2026-03-09T00:00:00.000001-04:00", "Mar 1 to Mar 9"],
	[march, march, "No data for this range"],
	["1969-12-29T05:00:00Z", "1969-12-30T05:00:00Z", "Dec 29"],
	["2400-02-29T05:00:00Z", "2400-03-01T05:00:00.000001Z", "Feb 29 to Mar 1"],
])("labels the included dates in a half-open range %s to %s", (from, to, expected) => {
	const result = {
		widgetId: "w",
		columns: [],
		rows: [],
		status: "complete" as const,
		receipt: {
			...receipt,
			range: { from, to },
			calendar: { ...receipt.calendar, timezone: "America/New_York" },
		},
	};
	expect(
		renderToStaticMarkup(
			<DashboardsProvider locale="en-US" client={fakeClient([])}>
				<Span result={result} />
			</DashboardsProvider>,
		).replaceAll("\u202F", " "),
	).toBe(`<p class="dd-tile-span">${expected}</p>`);
});

// A viewer who picks dates and sees a tile stay as it was takes the dashboard for broken. A
// tile that reads every date whatever is picked (lifetime figures) says so, once dates are
// picked: until then there is nothing for it to differ from.
const everyDate = { widgetId: "w", columns: [], rows: [], status: "complete" as const, receipt };
const spanOf = (result: TileResult, picks: Picks, shared?: string) =>
	renderToStaticMarkup(
		<DashboardsProvider locale="en-US" client={fakeClient([])}>
			<ScopeContext.Provider value={{ dashboardId: "d", picks }}>
				<Span result={result} shared={shared} />
			</ScopeContext.Provider>
		</DashboardsProvider>,
	);
const spanIn = (picks: Picks) => spanOf(everyDate, picks);
const MONTH = { range: { last: 30, unit: "day", includeCurrent: true } } as const;

it("says a tile that reads every date does, once the viewer has picked dates", () => {
	const picked = spanIn({ range: { last: 30, unit: "day", includeCurrent: true } });
	expect(picked).toContain('<p class="dd-tile-span">All time</p>');
});

it("says nothing of a tile's dates while no dates are picked, nor for a pick that is not of dates", () => {
	expect(spanIn({})).toBe("");
	expect(spanIn({ status: { op: "equals", values: ["open"] } })).toBe("");
});

it("says so too wherever the dashboard says dates of its own: beside them, a tile that says none is taken to share them", () => {
	expect(spanOf(everyDate, {}, "2026-08-23T00:00:00Z|2026-11-21T00:00:00Z")).toContain(
		'<p class="dd-tile-span">All time</p>',
	);
});

it("says nothing on a tile that reads every date where the dashboard says it shows all time: said once, there", () => {
	expect(spanOf(everyDate, {}, EVERY_DATE)).toBe("");
	// A tile of dates of its own still says them, beside a dashboard of all time.
	const october = {
		...receipt,
		range: { from: "2026-10-22T00:00:00Z", to: "2026-11-21T00:00:00Z" },
	};
	expect(spanOf({ ...everyDate, receipt: october }, {}, EVERY_DATE)).toContain("Oct 22 to Nov 20");
});

it("does not say a tile reads every date when it read none: one the viewer may not see", () => {
	expect(spanOf({ ...everyDate, unreadable: true }, MONTH)).toBe("");
});
