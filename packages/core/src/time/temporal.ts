import { Temporal } from "temporal-polyfill";
import type { Micros } from "./instant";

/**
 * All calendar and zone arithmetic goes through TC39 Temporal, with the IANA zone database
 * the runtime ships. This file is the only one that imports it.
 */
export { Temporal };

const NANOS_PER_MICRO = 1000n;

export function instantAt(micros: Micros): Temporal.Instant {
	return Temporal.Instant.fromEpochNanoseconds(BigInt(micros) * NANOS_PER_MICRO);
}

export function zonedAt(micros: Micros, zone: string): Temporal.ZonedDateTime {
	return instantAt(micros).toZonedDateTimeISO(zone);
}

/** Every instant here is a whole number of microseconds, so the division is exact. */
export function microsOf(value: { readonly epochNanoseconds: bigint }): Micros {
	return Number(value.epochNanoseconds / NANOS_PER_MICRO);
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
	return moment instanceof Date ? moment.getTime() * 1000 : microsOf(moment);
}
