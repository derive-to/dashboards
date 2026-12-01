import { calendarChart, lineChart, PALETTE } from "@derive-to/dashboards-charts";
import { chartColors, type Drawn, type TileRendererProps } from "@derive-to/dashboards-react";
import { calendarTable } from "./calendar-table";
import { type From, timeTableOf } from "./from-answer";
import { byCategory } from "./plan-bars";
import { byKey, leftOut, oneOf, type Plan } from "./plan-parts";
import { instead, type OverTime, overTime } from "./plan-time";

// A calendar of one value by day: a square for each day, stronger for more. It takes the line
// tile's query with a day's grain, one value and no split, read as the line tile reads it
// (`timeTableOf`), so a day's value is written, keyed and opened as a point of a line is. The
// week starts on the day the answer's calendar says (`receipt.calendar.weekStart`). A day opens
// its bucket's row; a day the answer has no row for opens nothing. Empty days of a count are
// zero only where the query asks the engine to fill them (`fill: "zero"`); otherwise they are
// days with no value, which the calendar draws as such. Any other answer is drawn as the line
// tile draws it, and named so: over time as lines, with no time axis as bars.

/** Why this answer cannot be read as one square for each day. */
function needsDays(props: TileRendererProps, drawn: Drawn): string | undefined {
	if (props.answer.time?.grain !== "day") return "A calendar needs dates by day: a square for each";
	if (drawn.split) return "A calendar has no split: it shades each day by one value";
	if (drawn.series.length !== 1) return "A calendar needs one value: it shades each day by it";
	return undefined;
}

/** The palette place of the calendar's one hue: its series' own, folded into the palette. */
function slotOf(drawn: Drawn) {
	const [slot] = chartColors(drawn.series, PALETTE);
	return slot === undefined ? {} : { slot };
}

/** The calendar of the answer's one value by day. None for an answer of any other shape. */
function daysOf(props: TileRendererProps, drawn: Drawn, from: From): Plan | undefined {
	const { calendar } = props.answer.receipt;
	const timed = timeTableOf(drawn, { ...from, zone: calendar.timezone, series: drawn.series });
	if (timed === undefined) return undefined;
	const data = calendarTable(props.answer, drawn, timed);
	const options = { weekStart: calendar.weekStart, ...slotOf(drawn) };
	return {
		drawn,
		drew: "calendar",
		// A day a reader opened is the one outlined: the busiest day's outline gives way to it.
		draw: (env, how) =>
			calendarChart(data, { ...options, ...(how?.held === true ? { best: false } : {}) }, env),
		// A day is a point of the one series, keyed by its bucket's label, as a line's point is.
		pointOf: byKey(timed.pointOf),
		...oneOf(drawn.series),
		notDrawn: leftOut([], { drawn, props, more: timed.unplaced }),
		points: data.x.buckets.length,
		empty: data.x.buckets.length === 0,
	};
}

/** Lines over time, as the line tile draws an answer it reads no level or fill in. */
const LINES: OverTime = {
	picture: () => ({ drew: "line", draw: (table, env) => lineChart(table, {}, env) }),
};

/**
 * A calendar tile's plan: a calendar of one value by day; any other answer over time, lines;
 * with no time axis, bars.
 */
export function daysPlan(props: TileRendererProps, drawn: Drawn, from: From): Plan | undefined {
	const why = needsDays(props, drawn);
	if (why === undefined) {
		const days = daysOf(props, drawn, from);
		if (days !== undefined) return days;
	}
	const fallback =
		overTime(props, drawn, LINES, from) ?? byCategory(props, drawn, "calendar", from);
	return instead(fallback, why ?? "A calendar needs dates by day: a square for each");
}
