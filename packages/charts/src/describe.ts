import { isRunning } from "@derive-to/dashboards-core";
import { betterWay, textAt, writerIn } from "./data/format";
import { lastAt } from "./data/rows";
import type { Bucket, Measure, Series, TimeTable, Unseen } from "./data/types";
import { ENGLISH } from "./data/words";

// A chart in a sentence or two, for a reader who cannot see it. Every kind's summary is built
// the same way: what the chart is and of what, how much of it there is, then the one or two
// things most worth saying. It is made from the same data as the picture, so the two cannot
// disagree. The sentences are English: a known gap, written down with the words a chart draws.

/**
 * How a count is written in a summary: the sentences are English, so its grouping is too. A
 * value the data gave is written by its measure, in the host's locale, as it is in the picture.
 */
const COUNT = writerIn("en-US");

/** A count with its noun: "1 row", "4 rows", "300,000 values". */
export const counted = (count: number, one: string, many = `${one}s`) =>
	`${COUNT.text(count)} ${count === 1 ? one : many}`;

/**
 * How many series a chart over time has, said only of several: one series is the chart itself,
 * and what has no value says so of none.
 */
const seriesSaid = (count: number) => (count > 1 ? counted(count, "series", "series") : undefined);

/**
 * How many things a chart was given, and how many it had room to draw: "9 rows, 3 shown". A
 * chart that drew none says only what it was given: a summary describes the data, and does not
 * add that there was no room for the picture.
 */
export const shownOf = (all: number, shown: number, one: string, many?: string) =>
	shown >= all || shown === 0
		? counted(all, one, many)
		: `${counted(all, one, many)}, ${COUNT.text(shown)} shown`;

/**
 * A summary: its opening ("Bar chart of Revenue", then what it is over and how much of it there
 * is, each after a comma), and the sentences after it. Every sentence ends in a full stop.
 */
export function summary(
	opening: readonly (string | undefined)[],
	sentences: readonly (string | undefined)[] = [],
): string {
	const head = opening.filter((part) => part !== undefined && part !== "").join(", ");
	return [head, ...sentences]
		.flatMap((s) => (s === undefined || s === "" ? [] : [s.endsWith(".") ? s : `${s}.`]))
		.join(" ");
}

/** What had no value and so was drawn as nothing: "No value: 2 rows"; nothing to say for none. */
export const noValue = (count: number, one: string, many?: string) =>
	count > 0 ? `No value: ${counted(count, one, many)}` : undefined;

/**
 * How a summary opens what it names as not drawn for one reason: the words of the line under the
 * plot (`unseenLine`), in English ("No value", "Below zero", "Zero", "Too small to draw", "No
 * paths", "Not shown"). Where the chart writes shares that leave them out, a missing value and one below zero
 * say so ("Below zero, not in the shares").
 */
export function whySaid(why: Unseen, shared = false): string {
	const left = shared ? ", not in the shares" : "";
	if (why === "none") return `No value${left}`;
	if (why === "below") return `Below zero${left}`;
	return { zero: "Zero", small: "Too small to draw", paths: "No paths", past: "Not shown" }[why];
}

/**
 * A summary's sentence naming what is not drawn for one reason, in the words of `whySaid`, the
 * first few by `name` and the rest counted ("Below zero: Refunds, −$40"); nothing for none.
 */
export const whyListed = <T>(
	why: Unseen,
	list: readonly T[],
	name: (one: T) => string,
	shared = false,
) => (list.length === 0 ? undefined : `${whySaid(why, shared)}: ${firstFew(list, name)}`);

/** What Other holds: "Other holds 16 parts: A, B, C, D, and 12 more"; nothing for none. */
export const otherHolds = (folded: readonly { label: string }[]) =>
	folded.length === 0
		? undefined
		: `Other holds ${counted(folded.length, "part")}: ${firstFew(folded, (one) => one.label)}`;

/** Said of a chart of a whole whose values do not add up: no part or path is drawn. */
export const notWholeSaid = (what: "part" | "path") =>
	`Its values do not add up to a whole, so no ${what} is drawn`;

/**
 * What a sized chart draws hollow, said apart from what has no value (which has no dot), in the
 * words its key says them by: the points with no size counted ("Drawn hollow, no MRR: 2
 * points"), and those whose size is below zero, which no area can show, each named with its size
 * as written, the first few and the rest counted ("Drawn hollow, MRR below zero: Acme, −$5").
 */
export function hollowSaid(
	points: { none: number; below: readonly string[] },
	name: string,
): (string | undefined)[] {
	const { none, below } = points;
	return [
		none > 0 ? `Drawn hollow, ${ENGLISH.noSize(name)}: ${counted(none, "point")}` : undefined,
		below.length > 0
			? `Drawn hollow, ${ENGLISH.sizeBelow(name)}: ${firstFew(below, (one) => one)}`
			: undefined,
	];
}

/** What the chart keeps in colour while the rest is grey context; nothing to say for none. */
export const focusSaid = (labels: readonly string[]) =>
	labels.length > 0 ? `In focus: ${labels.join(", ")}` : undefined;

/** Said after a value whose period is still running; nothing after one that is final. */
export const soFar = (bucket: Bucket | undefined) => (isRunning(bucket) ? " so far" : "");

/** What a time axis runs over: its first bucket to its last, or its one bucket. */
export function periodOf(titles: readonly string[]): string | undefined {
	const first = titles[0];
	const last = titles.at(-1);
	if (first === undefined || last === undefined) return undefined;
	return titles.length === 1 ? first : `${first} to ${last}`;
}

/**
 * A series' course in words: "Pro went from $12K to $48K"; "Pro began and ended at $12K" when
 * its first and last values read alike, since nothing "went" anywhere a reader can see; or,
 * with one value, "Pro was $12K in March 2026". "So far" when its last period is still
 * running. Nothing for a series with no value.
 */
export function course(
	series: Series,
	at: { titles: readonly string[]; table: TimeTable },
): string | undefined {
	const first = series.values.findIndex((v) => v !== null);
	const last = lastAt(series.values);
	if (first === -1) return undefined;
	const from = textAt(series, first) ?? "";
	const to = textAt(series, last) ?? "";
	const open = soFar(at.table.x.buckets[last]);
	if (first === last) return `${series.label} was ${to}${open} in ${at.titles[last] ?? ""}`;
	if (from === to) return `${series.label} began and ended at ${to}${open}`;
	return `${series.label} went from ${from} to ${to}${open}`;
}

/** How many of a list a sentence of a summary names before it counts the rest. */
export const FEW = 4;

/** How a list goes on: as it does, or with its rest counted. */
type FirstFew = {
	/** How many are named before the rest are counted: `FEW` in a sentence of a summary. */
	most?: number;
	/** How the rest are counted: "and 12 more" in a summary; in a tooltip, its host's words. */
	more?: (count: number) => string;
	/** What parts one from the next when none holds a comma of its own: ", " for names, "; " for clauses. */
	parted?: ", " | "; ";
};

/**
 * Some things in one list, the one form every kind names many in: the first few one by one,
 * each by `name`, then how many more as one more of the list ("Billing, Setup, Docs, Speed, and
 * 12 more"). Things that hold commas of their own are parted by semicolons ("Left, 2,700, 68%;
 * Right, 1,300, 32%; and 3 more"), so a reader can tell where one ends. Only the few named are
 * written, so a list of thousands costs a few. Every summary and tooltip that names many names
 * them here.
 */
export function firstFew<T>(
	things: readonly T[],
	name: (thing: T) => string,
	at: FirstFew = {},
): string {
	const named = things.slice(0, at.most ?? FEW).map((thing) => name(thing));
	const rest = things.length - named.length;
	const more = at.more ?? ((count: number) => `and ${COUNT.text(count)} more`);
	const parted = named.some((one) => one.includes(",")) ? "; " : (at.parted ?? ", ");
	return [...named, ...(rest > 0 ? [more(rest)] : [])].join(parted);
}

/**
 * What each series of a table did, in one sentence: the first few one by one, the rest counted
 * ("A went from $1 to $3; B was $2 in March 2026; and 3 more"). Every chart of a table over time
 * says it. Nothing when no series has a value.
 */
export function coursesSaid(table: TimeTable, titles: readonly string[]): string | undefined {
	const courses = table.series.flatMap((s) => course(s, { titles, table }) ?? []);
	return courses.length === 0 ? undefined : firstFew(courses, (one) => one, { parted: "; " });
}

/**
 * How many of a series' values are missing, before, between and after the ones it has: what a
 * chart says had no value, as every kind counts it. None for a series with no value at all,
 * which is said as a series.
 */
const unvalued = (series: Series) =>
	series.values.every((v) => v === null) ? 0 : series.values.filter((v) => v === null).length;

/** The buckets a series has values over: from its first value to its last. */
export const spanOf = <T>(series: Series, buckets: readonly T[]): T[] =>
	buckets.slice(
		series.values.findIndex((v) => v !== null),
		lastAt(series.values) + 1,
	);

/**
 * How the summary of any chart of a table over time opens: what it is, of what measure, how
 * many series (as `count` says it, else only of several), and over what period.
 */
export function openingOf(
	table: TimeTable,
	at: { what: string; titles: readonly string[]; count?: string | undefined },
): (string | undefined)[] {
	// Series of several measures are named by each: "of Tasks and Hours", never by the first alone.
	const measures = [...new Set(table.series.map((s) => s.measure.label))];
	const last = measures.at(-1);
	const named =
		measures.length > 1 ? `${measures.slice(0, -1).join(", ")} and ${last ?? ""}` : last;
	return [
		named === undefined ? at.what : `${at.what} of ${named}`,
		at.count ?? seriesSaid(table.series.length),
		periodOf(at.titles),
	];
}

/** What had no value in a table over time: the series with none, then the values the other series are missing. */
export const missingOf = (table: TimeTable) => [
	noValue(table.series.filter((s) => s.values.every((v) => v === null)).length, "series", "series"),
	noValue(
		table.series.reduce((sum, s) => sum + unvalued(s), 0),
		"value",
	),
];

/**
 * Whether a change went the better way, for a reader who cannot see its colour: said after
 * the change in every kind that colours one good or bad. Nothing for a change that reads as
 * none, or a measure that says neither way is better.
 */
export function worthSaid(sign: number, measure: Pick<Measure, "better">): string {
	const way = betterWay(sign, measure);
	if (way === 0) return "";
	return way > 0 ? ", which is better" : ", which is worse";
}
