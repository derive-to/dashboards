import * as fc from "fast-check";
import {
	type CalendarOptions,
	type Env,
	type Measure,
	type Scene,
	type TimeTable,
	timeBuckets,
} from "../src/index";
import { envs, headers, measures, placeSlots, settled, values } from "./arbitraries";
import { of, pathBounds, stopsOf } from "./scene";

// The calendars every law of a calendar is run over, and what each owes, worked out from the
// data given with the platform's own dates and never with the chart's code: any days from a few
// to more than a year, some with no bucket, some with no value, the first late and the last
// still running, any first day of the week, any palette place. `data(false)` is the table as
// given, and `data(true)` the same with every number that is not finite taken out.

const DAY = 86_400_000;

/** A date so many days after 1 January 2024, as a bucket names it: a leap day is among them. */
const dateAt = (days: number) => new Date(Date.UTC(2024, 0, 1 + days)).toISOString().slice(0, 10);

/** The week's first day as a host may give it; left out, it is Monday. */
const weekStarts = fc.constantFrom<0 | 1 | 6 | undefined>(undefined, 0, 1, 6);

/**
 * How many days a calendar has: a few, up to the three months of blocks, or up to a little more
 * than a year, which the least roomy picture the laws call roomy still holds in two bands.
 */
const counts = fc.oneof(
	{ weight: 3, arbitrary: fc.integer({ min: 0, max: 45 }) },
	{ weight: 3, arbitrary: fc.integer({ min: 46, max: 93 }) },
	{ weight: 4, arbitrary: fc.integer({ min: 94, max: 400 }) },
);

/** The most days a case holds. */
const MOST = 400;

/** One day a calendar owes a square: its key, its date, and what the data says of it. */
export type Owed = {
	key: string;
	/** Whole days from 1 January 1970 to its date. */
	at: number;
	year: number;
	month: number;
	day: number;
	/** 0 for Sunday. */
	weekday: number;
	value: number | null;
	/** Whether the data covers only part of it. */
	part: boolean;
};

/** A day owed at a date, with what a bucket of that date holds, if there is one. */
function owedAt(date: Date, key: string, held: { value: number | null; part: boolean }): Owed {
	return {
		key,
		at: Math.round(date.getTime() / DAY),
		year: date.getUTCFullYear(),
		month: date.getUTCMonth() + 1,
		day: date.getUTCDate(),
		weekday: date.getUTCDay(),
		...held,
	};
}

/**
 * Every day a table of days named by their dates owes a square: each date from its first
 * bucket's to its last's, with its bucket's value, or none where it has no bucket.
 */
function owedDays(table: TimeTable, dates = table.x.buckets.map((b) => b.label)): Owed[] {
	const [series] = table.series;
	const first = dates[0];
	const last = dates.at(-1);
	if (first === undefined || last === undefined) return [];
	const from = Date.parse(`${first}T00:00:00Z`);
	const span = Math.round((Date.parse(`${last}T00:00:00Z`) - from) / DAY) + 1;
	return Array.from({ length: span }, (_v, n) => {
		const date = new Date(from + n * DAY);
		const place = dates.indexOf(date.toISOString().slice(0, 10));
		const bucket = table.x.buckets[place];
		return owedAt(date, bucket?.label ?? date.toISOString().slice(0, 10), {
			value: place < 0 ? null : settled(series?.values[place] ?? null),
			part: bucket?.partial !== undefined,
		});
	});
}

/** One calendar to draw: its table as given or settled, its options, its room, and what it owes. */
export type Case = {
	data: (clean: boolean) => TimeTable;
	options: CalendarOptions;
	env: Env;
	weekStart: 0 | 1 | 6;
	measure: Measure;
	owed: readonly Owed[];
};

export const calendars: fc.Arbitrary<Case> = fc
	.record({
		start: fc.integer({ min: 0, max: 900 }),
		count: counts,
		cells: fc.array(values, { minLength: MOST, maxLength: MOST }),
		// No skip is the first bucket, so a late start is never skipped.
		skips: fc.array(fc.integer({ min: 1, max: MOST - 1 }), { maxLength: 6 }),
		running: fc.boolean(),
		late: fc.boolean(),
		measure: measures,
		weekStart: weekStarts,
		slot: fc.option(placeSlots, { nil: undefined }),
		header: headers,
		env: envs,
	})
	.map((given): Case => {
		const { count, running, late, measure } = given;
		const all = timeBuckets(dateAt(given.start), { grain: "day", count, running, late });
		const keep = (i: number) => !given.skips.includes(i);
		const data = (clean: boolean): TimeTable => ({
			x: { ...all, buckets: all.buckets.filter((_b, i) => keep(i)) },
			series: [
				{
					key: "s0",
					label: "Series",
					measure,
					values: given.cells
						.slice(0, count)
						.filter((_v, i) => keep(i))
						.map((value) => (clean ? settled(value) : value)),
				},
			],
		});
		const options: CalendarOptions = {
			...given.header,
			...(given.weekStart === undefined ? {} : { weekStart: given.weekStart }),
			...(given.slot === undefined ? {} : { slot: given.slot }),
		};
		const weekStart = given.weekStart ?? 1;
		return { data, options, env: given.env, weekStart, measure, owed: owedDays(data(true)) };
	});

/** The zones a table of days may be read in: ahead of UTC, behind it, on it, and one a half hour off. */
const ZONES = ["UTC", "Pacific/Auckland", "America/Los_Angeles", "Asia/Kolkata", "Europe/Berlin"];

/**
 * Calendars whose buckets are named by words no date can be read from, in a zone: each day's
 * date is known to the chart only by its first instant there. What they owe is worked out from
 * the dates the buckets were made for.
 */
export const zonedCalendars = fc
	.record({
		start: fc.integer({ min: 0, max: 900 }),
		count: fc.oneof(fc.integer({ min: 1, max: 93 }), fc.integer({ min: 94, max: 300 })),
		zone: fc.constantFrom(...ZONES),
		weekStart: weekStarts,
		measure: measures,
	})
	.map(({ start, count, zone, weekStart, measure }) => {
		const dated = timeBuckets(dateAt(start), { grain: "day", count, timezone: zone });
		const table: TimeTable = {
			x: {
				...dated,
				zone,
				buckets: dated.buckets.map((bucket, i) => ({ ...bucket, label: `day ${String(i)}` })),
			},
			series: [
				{
					key: "s0",
					label: "Series",
					measure,
					values: dated.buckets.map((_b, i) => i % 9),
				},
			],
		};
		const dates = dated.buckets.map((bucket) => bucket.label);
		return {
			table,
			options: weekStart === undefined ? {} : { weekStart },
			weekStart: weekStart ?? 1,
			owed: owedDays(table, dates).map((day, i) => ({ ...day, key: `day ${String(i)}` })),
		};
	});

/** Where a day's square is drawn, by the day's key: the box of its edge. */
export function squaresIn(scene: Scene): Map<string, Spot> {
	return new Map(
		of(scene, "grid", "path").flatMap((edge) =>
			pathBounds(edge.d).map((box) => [edge.key ?? "", { left: box.left, top: box.top }] as const),
		),
	);
}

/** A day's column in a week that starts on a given day, from the date alone. */
const columnOf = (day: Owed, weekStart: number) => (day.weekday - weekStart + 7) % 7;

/** The week a day is in, counted from the week that holds 1 January 1970. */
export const weekOf = (day: Owed, weekStart: number) =>
	Math.floor((day.at - columnOf(day, weekStart)) / 7);

/** The span of days up to which a calendar owes a block for each month: three months at their longest. */
const BLOCK_DAYS = 93;

/** Which arrangement a calendar owes, by its span of days alone. */
export const arrangementOwed = (owed: readonly Owed[]) =>
	owed.length <= BLOCK_DAYS ? "blocks" : "weeks";

/** Where a square is: its left and its top. */
type Spot = { left: number; top: number };

/** What days are placed by: where each square is, and the week's first day. */
type Placing = { squares: Map<string, Spot>; weekStart: number };

/** Two days, the later first, and where their squares are. */
type Pair = { day: Owed; before: Owed; here: Spot; there: Spot; sameWeek: boolean };

/**
 * Whether a day stands rightly after another in a block of its month. In one week, the later
 * day is further right in the same row; in a later week, lower; and a week on, straight under.
 * Days of two months are in two blocks, and are not held to each other.
 */
function inBlock({ day, before, here, there, sameWeek }: Pair): boolean {
	if (day.month !== before.month) return true;
	const placed = sameWeek ? here.top === there.top && here.left > there.left : here.top > there.top;
	return placed && (day.at - before.at !== 7 || here.left === there.left);
}

/**
 * Whether a day stands rightly after another in columns of weeks. In one week, the later day is
 * lower in the same column. A week on, it is in the same row further right, or in a later band,
 * lower.
 */
function inWeeks({ day, before, here, there, sameWeek }: Pair): boolean {
	if (sameWeek) return here.left === there.left && here.top > there.top;
	const on = here.top === there.top ? here.left > there.left : here.top > there.top;
	return day.at - before.at !== 7 || on;
}

/** What is wrong with where a day stands after another, by a rule: nothing, or which day. */
function faultOf(pair: Pick<Pair, "day" | "before">, at: Placing, rule: (pair: Pair) => boolean) {
	const { day, before } = pair;
	const here = at.squares.get(day.key);
	const there = at.squares.get(before.key);
	if (here === undefined || there === undefined) return [`${day.key} has no square`];
	const sameWeek = weekOf(day, at.weekStart) === weekOf(before, at.weekStart);
	return rule({ day, before, here, there, sameWeek }) ? [] : [`${day.key} after ${before.key}`];
}

/**
 * Every day a scene does not draw where its date owes it, in the arrangement its span owes:
 * each day is held to the day before it and to the day a week before it. In a calendar of
 * weeks, days that share a height share a weekday too.
 */
export function misplaced(scene: Scene, owed: readonly Owed[], weekStart: number): string[] {
	const at: Placing = { squares: squaresIn(scene), weekStart };
	const rule = arrangementOwed(owed) === "blocks" ? inBlock : inWeeks;
	const steps = owed.flatMap((day, i) =>
		[owed[i - 1], owed[i - 7]].flatMap((before) =>
			before === undefined ? [] : faultOf({ day, before }, at, rule),
		),
	);
	if (arrangementOwed(owed) === "blocks") return steps;
	const rows = Map.groupBy(owed, (day) => at.squares.get(day.key)?.top ?? Number.NaN);
	const mixed = [...rows.values()].flatMap((row) =>
		new Set(row.map((day) => columnOf(day, weekStart))).size > 1
			? [`a row of ${row[0]?.key ?? ""}`]
			: [],
	);
	return [...steps, ...mixed];
}

/**
 * The one day a calendar owes an outline: the highest of its whole days as their values are
 * written, by sorting, apart from the chart's own way. None when it has fewer than two days
 * with a value, or its two highest whole days read alike.
 */
export function busiestOwed(owed: readonly Owed[], measure: Measure): Owed | undefined {
	const valued = owed.flatMap((day) => (day.value === null ? [] : [{ day, value: day.value }]));
	const whole = valued.filter(({ day }) => !day.part).toSorted((a, b) => b.value - a.value);
	const [first, second] = whole;
	if (valued.length < 2 || first === undefined) return undefined;
	const alike =
		second !== undefined &&
		(second.value === first.value || measure.text(second.value) === measure.text(first.value));
	return alike ? undefined : first.day;
}

/** The squares a pointer finds, each by its stop's own box: their sides, and where they start. */
export const boxesIn = (scene: Scene) =>
	stopsOf(scene).flatMap((stop) => (stop.band === undefined ? [] : [stop.band]));
