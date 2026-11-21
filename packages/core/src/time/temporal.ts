import { Temporal } from "temporal-polyfill";
import type { Micros } from "./instant";

/**
 * All calendar and zone arithmetic goes through TC39 Temporal, with the IANA zone database
 * the runtime ships. This file is the only one that imports it.
 */
export { Temporal };

const NANOS_PER_MICRO = 1000n;

export function instantAt(micros: Micros): Temporal.Instant {
	return Temporal.Instant.fromEpochNanoseconds(micros * NANOS_PER_MICRO);
}

export function zonedAt(micros: Micros, zone: string): Temporal.ZonedDateTime {
	return instantAt(micros).toZonedDateTimeISO(zone);
}

/**
 * An instant as whole microseconds, rounded down: every instant the library makes is a whole
 * number of them, and a host's own nanoseconds go to the microsecond they fall in.
 */
export function microsOf(value: { readonly epochNanoseconds: bigint }): Micros {
	const nanos = value.epochNanoseconds;
	const whole = nanos / NANOS_PER_MICRO;
	return nanos % NANOS_PER_MICRO < 0n ? whole - 1n : whole;
}

/** Whether the runtime's zone database knows this zone name. */
export function isZone(zone: string): boolean {
	try {
		Temporal.PlainDate.from("2000-01-01").toZonedDateTime(zone);
		return true;
	} catch {
		return false;
	}
}

/**
 * A moment as a host has one: a `Date`, or any Temporal `Instant` (the polyfill's or a native
 * one). Never a bare number, so milliseconds and microseconds cannot be confused.
 */
export type Moment = Date | { readonly epochNanoseconds: bigint };

/** A moment as whole microseconds since the epoch. */
export function momentMicros(moment: Moment): Micros {
	return moment instanceof Date ? BigInt(moment.getTime()) * 1000n : microsOf(moment);
}
