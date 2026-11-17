import type { Grain, TimeX } from "../data/types";
import type { Font, TextMeasurer } from "../text/measure";
import { type Parts, partsOf, type TickKind, tickText } from "./calendar";

// Which buckets a time axis names. Ticks fall on the calendar's own boundaries (a week's
// Monday, a month's first day, a year's January), never every nth bucket, and the finest set
// whose labels fit side by side is the one drawn. Labels are never rotated or cut.

export type TimeTick = { index: number; x: number; text: string };

type Pick = (parts: Parts, before: Parts | undefined) => boolean;
type Level = { kind: TickKind; pick: Pick };

const every: Pick = () => true;
const dayStart: Pick = (p) => p.hour === 0;
const monthStart: Pick = (p, b) =>
	dayStart(p, b) &&
	(p.day === 1 || (b !== undefined && (b.month !== p.month || b.year !== p.year)));
const monthIn =
	(step: number): Pick =>
	(p, b) =>
		monthStart(p, b) && (p.month - 1) % step === 0;
const yearStart: Pick = (p, b) =>
	(monthStart(p, b) && p.month === 1) || (b !== undefined && b.year !== p.year);
const yearIn =
	(step: number): Pick =>
	(p, b) =>
		yearStart(p, b) && p.year % step === 0;
const hourIn =
	(step: number): Pick =>
	(p) =>
		p.hour % step === 0;
const monday: Pick = (p, b) => dayStart(p, b) && p.weekday === 1;

const YEARS: readonly Level[] = [1, 2, 5, 10, 20, 50, 100].map((step) => ({
	kind: "year",
	pick: yearIn(step),
}));
const MONTHS: readonly Level[] = [1, 3, 6].map((step) => ({ kind: "month", pick: monthIn(step) }));

/** Each grain's levels, finest first. */
const LEVELS: Record<Grain, readonly Level[]> = {
	hour: [
		{ kind: "hour", pick: every },
		...[3, 6, 12].map((step): Level => ({ kind: "hour", pick: hourIn(step) })),
		{ kind: "day", pick: dayStart },
		{ kind: "day", pick: monday },
		...MONTHS,
		...YEARS,
	],
	day: [{ kind: "day", pick: every }, { kind: "day", pick: monday }, ...MONTHS, ...YEARS],
	week: [{ kind: "day", pick: every }, ...MONTHS, ...YEARS],
	month: [...MONTHS, ...YEARS],
	quarter: [{ kind: "month", pick: every }, ...YEARS],
	year: YEARS,
};

/** Room between two labels, and the least room a tick takes: labels are never packed tighter. */
const GAP = 14;
const PER_TICK = 56;

export type TickRoom = {
	/** Each bucket's middle, in pixels. */
	center: (index: number) => number;
	/** The pixels labels may use. */
	min: number;
	max: number;
	measure: TextMeasurer;
	font: Font;
	locale?: string;
};

/** The ticks a time axis draws: the finest level that fits, else its first and last bucket. */
export function timeTicks(x: TimeX, room: TickRoom): TimeTick[] {
	const parts = partsOf(x);
	const most = Math.max(2, Math.floor((room.max - room.min) / PER_TICK));
	for (const level of LEVELS[x.grain]) {
		const picked = parts.flatMap((p, i) => (level.pick(p, parts[i - 1]) ? [i] : []));
		const ticks = labelled(picked, parts, { kind: level.kind, room });
		if (picked.length >= 2 && picked.length <= most && fits(ticks, room)) return ticks;
	}
	return ends(parts, { kind: LEVELS[x.grain][0]?.kind ?? "day", room });
}

/** The ticks of some buckets, each named as shortly as the tick before it allows. */
function labelled(
	picked: readonly number[],
	parts: readonly Parts[],
	how: { kind: TickKind; room: TickRoom },
): TimeTick[] {
	const { kind, room } = how;
	return picked.flatMap((index, at) => {
		const own = parts[index];
		if (own === undefined) return [];
		const before = parts[picked[at - 1] ?? -1];
		const text = tickText(kind, { parts: own, before }, room.locale);
		return [{ index, text, x: held(room.center(index), text, room) }];
	});
}

/** A label's middle, moved so the whole label stays inside the room. */
function held(center: number, text: string, room: TickRoom): number {
	const half = room.measure(text, room.font) / 2;
	return Math.min(Math.max(center, room.min + half), room.max - half);
}

/** Whether every label clears the one before it. */
function fits(ticks: readonly TimeTick[], room: TickRoom): boolean {
	const width = (t: TimeTick) => room.measure(t.text, room.font);
	return ticks.every((tick, i) => {
		const before = ticks[i - 1];
		return before === undefined || tick.x - before.x >= (width(tick) + width(before)) / 2 + GAP;
	});
}

/** The first and last bucket, or the first alone when the two would touch. */
function ends(parts: readonly Parts[], how: { kind: TickKind; room: TickRoom }): TimeTick[] {
	if (parts.length === 0) return [];
	const both = labelled(parts.length > 1 ? [0, parts.length - 1] : [0], parts, how);
	return fits(both, how.room) ? both : both.slice(0, 1);
}
