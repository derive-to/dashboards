import { checkInput, HEADER, keysOf } from "../data/clean";
import type { Env, Header, TimeTable, ValueIn } from "../data/types";
import { wordsOf } from "../data/words";
import { bare, headerNodes, whyBare } from "../layout/frame";
import { deepestOn } from "../marks/shade";
import type { Scene } from "../scene/types";
import { MARK, seriesPaint } from "../theme";
import { cleaned, endsOf, shadeFor, weekStartOf } from "./calendar-data";
import { layoutOf } from "./calendar-layout";
import {
	bestNodes,
	type CalendarAt,
	dayNodes,
	keyNodes,
	numberNodes,
	wordNodes,
} from "./calendar-marks";
import { describeCalendar, stopsOf } from "./calendar-words";

// A calendar of one measure by day: a square for each day, stronger for more. It answers which
// days were busy, over a month to a year. It takes the table a line chart takes, with a day in
// each bucket and one series. One hue, pale to deep, by the heatmap's own shading; the key under
// the header says what pale and deep mean, and the busiest day is outlined.

export type CalendarOptions = Header & {
	/** The week's first day: 0 Sunday, 1 Monday, 6 Saturday. Left out: Monday. */
	weekStart?: 0 | 1 | 6;
	/** The palette place of the calendar's one colour. */
	slot?: number;
};

/** The keys calendarChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<CalendarOptions>({ ...HEADER, weekStart: true, slot: true });

/** How many stops a week is: up and down move a pointer's keyboard this many days. */
const WEEK = 7;

/** A calendar heatmap of one measure by day. */
export function calendarChart(
	given: TimeTable<ValueIn>,
	options: CalendarOptions,
	env: Env,
): Scene {
	const checked = checkInput({ what: "table", data: given }, options, env, {
		known: KEYS,
		slot: true,
	});
	const weekStart = weekStartOf(options.weekStart);
	const data = cleaned(checked);
	const { measure } = data.series;
	const summary = describeCalendar(data, { measure, env });
	const ends = endsOf(data);
	// With no day, no value, or no room for a square a pointer could find, the calendar is its
	// header and one line that says which.
	const layout =
		ends === undefined ? undefined : layoutOf(data, { header: options, weekStart }, env);
	if (ends === undefined || layout === undefined) {
		const has = { rows: data.given.length > 0, values: ends !== undefined };
		return bare(env, options, summary, whyBare(has, wordsOf(env)));
	}
	const own = seriesPaint(options.slot ?? 0);
	const at: CalendarAt = {
		layout,
		measure,
		shade: shadeFor(ends),
		own,
		// With the days' numbers on them, the squares stop at the depth ink still reads on.
		deepest: layout.number === undefined ? MARK.deepestBare : deepestOn([own]),
		env,
	};
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		summary,
		nodes: [
			...headerNodes(env, options),
			...keyNodes(at),
			...wordNodes(layout.words),
			...dayNodes(at),
			...bestNodes(at),
			...numberNodes(at),
		],
		hover: { snap: "nearest", stride: WEEK, stops: stopsOf(data, at) },
	};
}
