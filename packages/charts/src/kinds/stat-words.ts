import type { Env, TimeTable } from "../data/types";
import { course, missingOf, noValue, periodOf, spanOf, summary, worthSaid } from "../describe";
import { bucketTitles } from "../scale/calendar";
import type { HoverStop } from "../scene/types";
import type { Change, Stat } from "./stat-data";
import { colorOf, type StatAt } from "./stat-marks";
import { timeStops } from "./time-chart";

// What a stat says: its summary for a reader who cannot see it (the number, its change and
// whether that is the better way, and its course), and what a pointer finds along its course.

/** The change in words, and whether it is the better way, for a reader who cannot see its colour. */
function changeSentence(change: Change, stat: Stat): string {
	if (change.way === "flat") return `No change vs ${change.against}`;
	const moved = change.way === "up" ? "Up" : "Down";
	const far = change.amount === undefined ? "" : ` ${change.amount}`;
	return `${moved}${far} vs ${change.against}${worthSaid(change.sign, stat.measure)}`;
}

/** The course under the number, in words: where it went from and to, and over what. */
function courseSaid(table: TimeTable | undefined, env: Env): string | undefined {
	const [series] = table?.series ?? [];
	if (table === undefined || series === undefined) return undefined;
	const titles = bucketTitles(table.x, env.locale);
	const went = course({ ...series, label: "It" }, { titles, table });
	// The period its values run over: from the first bucket with one to the last.
	const valued = spanOf(series, titles);
	const over = periodOf(valued);
	return went === undefined || over === undefined || valued.length < 2 ? went : `${went}, ${over}`;
}

/** What a stat's words are written with: the course under its number, when it has one, and the reader's locale. */
export type Wording = { table: TimeTable | undefined; env: Env };

/**
 * What the stat shows, in words: the number, its change, and the course under it. A stat
 * leaves nothing out for want of room, so it takes no count of what was shown.
 */
export function describeStat(stat: Stat, { table, env }: Wording): string {
	return summary(
		[`Stat of ${stat.measure.label}`, stat.text],
		[
			stat.change === undefined ? undefined : changeSentence(stat.change, stat),
			courseSaid(table, env),
			noValue(stat.value === null ? 1 : 0, "number"),
			...(table === undefined ? [] : missingOf(table)),
		],
	);
}

/** What a pointer finds along the course: one stop a period, with the value there. */
export function stopsOf(at: StatAt, table: TimeTable): HoverStop[] {
	const { course: drawn, plot } = at.layout;
	if (drawn === undefined) return [];
	return timeStops({ x: table.x, series: [drawn.series] }, at.env, {
		plot,
		center: drawn.center,
		titles: bucketTitles(table.x, at.env.locale),
		paints: [colorOf(drawn.series, at)],
		y: (series, i) => {
			const value = series.values[i] ?? null;
			return value === null ? undefined : drawn.place(value);
		},
	});
}
