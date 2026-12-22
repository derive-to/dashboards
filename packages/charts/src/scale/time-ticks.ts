import type { Grain, TimeX } from "../data/types";
import { spaced, type TextMeasurer } from "../text/measure";
import { SPACE, TEXT } from "../theme";
import {
	type DateWriter,
	dateWriter,
	type Parts,
	partsOf,
	type TickKind,
	tickText,
} from "./calendar";

// Which buckets a time axis names. Ticks fall on the calendar's own boundaries (a week's
// Monday, a month's first day, a year's January), never every nth bucket, and the finest set
// whose labels fit side by side is the one drawn. Labels are never rotated or cut.

export type TimeTick = { index: number; x: number; text: string };

type TickPick = (parts: Parts, before: Parts | undefined) => boolean;
type Level = { kind: TickKind; pick: TickPick };

const every: TickPick = () => true;
/** A day's number since 1970: two buckets a day or more apart differ in it. */
const dayNumber = (p: Parts) => Date.UTC(p.year, p.month - 1, p.day) / 86_400_000;
/**
 * The first bucket of a day: its midnight, or, where hours with no data are left out (a count
 * by hour over a month), the first hour the day has.
 */
const dayStart: TickPick = (p, b) =>
	(p.hour === 0 && (p.minute ?? 0) === 0) || (b !== undefined && dayNumber(b) !== dayNumber(p));
const monthStart: TickPick = (p, b) =>
	dayStart(p, b) &&
	(p.day === 1 || (b !== undefined && (b.month !== p.month || b.year !== p.year)));
const monthIn =
	(step: number): TickPick =>
	(p, b) =>
		monthStart(p, b) && (p.month - 1) % step === 0;
const yearStart: TickPick = (p, b) =>
	(monthStart(p, b) && p.month === 1) || (b !== undefined && b.year !== p.year);
const yearIn =
	(step: number): TickPick =>
	(p, b) =>
		yearStart(p, b) && p.year % step === 0;
const hourIn =
	(step: number): TickPick =>
	(p) =>
		(p.minute ?? 0) === 0 && p.hour % step === 0;
/** A day's place in its week, Monday first. */
const inWeek = (p: Parts) => (p.weekday + 6) % 7;
/** The first bucket of a week: its Monday, or the first day after it the buckets have. */
const monday: TickPick = (p, b) =>
	dayStart(p, b) &&
	(b === undefined ? p.weekday === 1 : dayNumber(p) - dayNumber(b) >= 7 || inWeek(p) < inWeek(b));

const YEARS: readonly Level[] = [1, 2, 5, 10, 20, 50, 100].map((step) => ({
	kind: "year",
	pick: yearIn(step),
}));
const MONTHS: readonly Level[] = [1, 3, 6].map((step) => ({ kind: "month", pick: monthIn(step) }));

/** Each grain's levels, finest first. */
const COARSER: readonly Level[] = [
	...[3, 6, 12].map((step): Level => ({ kind: "hour", pick: hourIn(step) })),
	{ kind: "day", pick: dayStart },
	{ kind: "day", pick: monday },
	...MONTHS,
	...YEARS,
];
const LEVELS: Record<Grain, readonly Level[]> = {
	minute: [
		...[1, 2, 5, 10, 15, 30].map(
			(step): Level => ({ kind: "minute", pick: (p) => (p.minute ?? 0) % step === 0 }),
		),
		{ kind: "hour", pick: hourIn(1) },
		...COARSER,
	],
	hour: [{ kind: "hour", pick: every }, ...COARSER],
	day: [{ kind: "day", pick: every }, { kind: "day", pick: monday }, ...MONTHS, ...YEARS],
	week: [{ kind: "day", pick: every }, ...MONTHS, ...YEARS],
	month: [...MONTHS, ...YEARS],
	quarter: [{ kind: "month", pick: every }, ...YEARS],
	year: YEARS,
};

/** The least room a tick takes: labels are never packed tighter. */
const PER_TICK = 56;

export type TickRoom = {
	/** Each bucket's middle, in pixels. */
	center: (index: number) => number;
	/** The pixels labels may use. */
	min: number;
	max: number;
	measure: TextMeasurer;
	locale?: string;
};

/** The ticks a time axis draws: the finest level that fits, else its first and last bucket. */
export function timeTicks(x: TimeX, room: TickRoom): TimeTick[] {
	const parts = partsOf(x);
	const write = dateWriter(room.locale);
	const most = Math.max(2, Math.floor((room.max - room.min) / PER_TICK));
	for (const level of levelsOf(x.grain, parts)) {
		const picked = parts.flatMap((p, i) => (level.pick(p, parts[i - 1]) ? [i] : []));
		// A level with too many ticks for the room is not worth naming to find that out.
		if (picked.length < 2 || picked.length > most) continue;
		const ticks = labelled(picked, parts, { kind: level.kind, room, write });
		if (fits(ticks, room)) return ticks;
	}
	return ends(parts, { kind: endKind(x.grain, parts), room, write });
}

/** The days hours may run over and still be named by the hour: past them, a tick every few hours reads "12 PM" again and again. */
const HOURS_FOR = 2;

/** The levels an axis may name its ticks at: by days, not hours, where its hours run over many days. */
function levelsOf(grain: Grain, parts: readonly Parts[]): readonly Level[] {
	const first = parts[0];
	const last = parts.at(-1);
	const days = first === undefined || last === undefined ? 0 : dayNumber(last) - dayNumber(first);
	return (grain === "hour" || grain === "minute") && days > HOURS_FOR
		? LEVELS.hour.filter((level) => level.kind !== "hour")
		: LEVELS[grain];
}

/** How an axis's two ends are named: as its ticks are, but by date where its hours run over days. */
function endKind(grain: Grain, parts: readonly Parts[]): TickKind {
	const first = parts[0];
	const last = parts.at(-1);
	const fine = LEVELS[grain][0]?.kind ?? "day";
	if (first === undefined || last === undefined || dayNumber(first) === dayNumber(last))
		return fine;
	if (grain === "minute") {
		const hours = (dayNumber(last) - dayNumber(first)) * 24 + last.hour - first.hour;
		return hours < 24 ? "minute" : "day";
	}
	return grain === "hour" ? "day" : fine;
}

/** How ticks are named: how fine their labels are, the room they have, and what writes them. */
type TickNaming = { kind: TickKind; room: TickRoom; write: DateWriter };

/** The ticks of some buckets, each named as shortly as the tick before it allows. */
function labelled(picked: readonly number[], parts: readonly Parts[], how: TickNaming): TimeTick[] {
	const { kind, room } = how;
	return picked.flatMap((index, at) => {
		const own = parts[index];
		if (own === undefined) return [];
		const before = parts[picked[at - 1] ?? -1];
		const text = tickText(
			kind,
			{ parts: own, ...(before === undefined ? {} : { before }) },
			how.write,
		);
		return [{ index, text, x: held(room.center(index), text, room) }];
	});
}

/** A label's middle, moved so the whole label stays inside the room. */
function held(center: number, text: string, room: TickRoom): number {
	const half = room.measure(text, TEXT.tick) / 2;
	return Math.min(Math.max(center, room.min + half), room.max - half);
}

/** Whether every label clears the one before it. */
function fits(ticks: readonly TimeTick[], room: TickRoom): boolean {
	return spaced(
		ticks.map((tick) => ({ x: tick.x, width: room.measure(tick.text, TEXT.tick) })),
		SPACE.ticks,
	);
}

/** The first and last bucket, or the first alone when the two would touch. */
function ends(parts: readonly Parts[], how: TickNaming): TimeTick[] {
	if (parts.length === 0) return [];
	const both = labelled(parts.length > 1 ? [0, parts.length - 1] : [0], parts, how);
	return fits(both, how.room) ? both : both.slice(0, 1);
}

/** The first and last bucket of a time axis, named as its ticks would be, or the first alone when the two would touch. */
export function endTicks(x: TimeX, room: TickRoom): TimeTick[] {
	const parts = partsOf(x);
	const multiYear = parts[0]?.year !== parts.at(-1)?.year;
	return ends(parts, {
		kind: multiYear ? "year" : (LEVELS[x.grain][0]?.kind ?? "day"),
		room,
		write: dateWriter(room.locale),
	});
}
