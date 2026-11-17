import type { Series, TimeTable } from "./data/types";

// A chart in a sentence or two, for a reader who cannot see it: what is drawn, over what, and
// where each series starts and ends. It is made from the same data as the picture, so the two
// cannot disagree.

/** The first and last places a series has a value. */
function ends(series: Series): { first: number; last: number } | undefined {
	const first = series.values.findIndex((v) => v !== null);
	const last = series.values.findLastIndex((v) => v !== null);
	return first === -1 ? undefined : { first, last };
}

/** "Pro went from $12K to $48K" or, with one value, "Pro was $12K". */
function course(series: Series, titles: readonly string[]): string | undefined {
	const at = ends(series);
	if (at === undefined) return undefined;
	const from = series.values[at.first] ?? 0;
	const to = series.values[at.last] ?? 0;
	const text = series.measure.text;
	if (at.first === at.last) return `${series.label} was ${text(to)} in ${titles[at.last] ?? ""}`;
	return `${series.label} went from ${text(from)} to ${text(to)}`;
}

/** The most series a summary names one by one; the rest are counted. */
const NAMED = 4;

/** What a chart over time shows, in words. */
export function describeTime(
	table: TimeTable,
	at: { what: string; titles: readonly string[] },
): string {
	const first = at.titles[0];
	const last = at.titles.at(-1);
	const span = first === undefined || last === undefined ? "" : `, ${first} to ${last}`;
	const courses = table.series.slice(0, NAMED).flatMap((s) => course(s, at.titles) ?? []);
	const more = table.series.length - NAMED;
	const rest = more > 0 ? [`and ${String(more)} more series`] : [];
	const measure = table.series[0]?.measure.label;
	const head = `${at.what}${measure === undefined ? "" : ` of ${measure}`}${span}.`;
	return [head, [...courses, ...rest].join("; ")].filter((part) => part !== "").join(" ");
}
