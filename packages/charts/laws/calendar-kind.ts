import { calendarChart, type Measure, type Value } from "../src/index";
import { fromJanuary, HEADER, type Kind, revenue } from "./every-kind-cases";

// The calendar on one small input, for the laws every kind keeps (`every-kind.ts`): ten days of
// revenue from 1 January 2026, one with no value and the last still running; made from a list of
// values, each is a day. A calendar draws one series, so it has no two things of one label to
// tell apart.

/** Days from 1 January 2026, the last still running. */
const days = (values: readonly Value[], measure: Measure = revenue) =>
	fromJanuary([values], { grain: "day", running: true, measure });

const DAYS = [12, 30, 0, null, 18, 24, 9, 15, 21, 6];

export const CALENDAR: Kind = {
	headed: (h, e) => calendarChart(days(DAYS), h, e),
	draw: (e) => calendarChart(days(DAYS), HEADER, e),
	missing: (e) => calendarChart(days([null, Number.NaN]), HEADER, e),
	empty: (e) => calendarChart(days([]), HEADER, e),
	from: (values, of, e) => calendarChart(days(values, of), HEADER, e),
	why: { empty: "No rows" },
	missingDates: ["2026-01-01", "2026-01-02"],
};
