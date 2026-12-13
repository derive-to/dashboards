import { describe, expect, it } from "vitest";
import { explicitSpan, lastIncludedMillisecond, parseTextTime } from "../src/index";
import { microsOf, Temporal } from "../src/time/temporal";
import { parseRangeEnd } from "../src/time/text-time";

// Text time is read with its grammar and whole-number arithmetic, so a browser reads a bucket's
// edge without a calendar library. The calendar library is the oracle: this law holds the
// reader to it on every text of a small world: days that are and are not real, every
// separator (RFC 3339 allows a lower-case `t` and `z`), clock times in and out of range, every
// length of fraction (RFC 3339 allows any), and offsets at and past their limits.

const DAYS = [
	"2026-11-09",
	"2024-02-29",
	"1900-02-29",
	"2000-02-29",
	"2100-02-29",
	"2400-02-29",
	"2026-02-29",
	"2026-02-30",
	"2026-04-31",
	"2026-13-01",
	"2026-00-10",
	"2026-01-00",
	"0000-01-01",
	"0001-01-01",
	"0099-12-31",
	"1969-12-31",
	"1970-01-01",
	"1600-01-01",
	"2300-01-01",
	"2300-06-15",
	"9999-12-31",
];
const BETWEEN = ["T", " ", "t", ""];
const CLOCKS = ["00:00:00", "05:00:00", "23:59:59", "24:00:00", "12:60:00", "12:00:60"];
const FRACTIONS = [
	"",
	".0",
	".5",
	".123",
	".123456",
	".000001",
	".999999",
	".1234567",
	".0000001",
	".9999999",
	".123456000",
	".123456789",
	".1234567891",
	".999999999999",
	".",
];
const ZONES = [
	"+00",
	"-08",
	"+14",
	"+15",
	"Z",
	"z",
	"",
	"+00:00",
	"-00:00",
	"+05:30",
	"-08:00",
	"+14:00",
	"-14:00",
	"+14:01",
	"+15:00",
	"+05:60",
	"+0530",
];

const TEXTS = DAYS.flatMap((day) =>
	BETWEEN.flatMap((between) =>
		CLOCKS.flatMap((clock) =>
			FRACTIONS.flatMap((fraction) =>
				ZONES.map((zone) => `${day}${between}${clock}${fraction}${zone}`),
			),
		),
	),
);

/** The grammar, written again for the oracle: what a text must be before the library reads it. */
const GRAMMAR =
	/^\d{4}-\d{2}-\d{2}[Tt ]([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?([Zz]|[+-](0\d|1[0-3])(:[0-5]\d)?|[+-]14(:00)?)$/u;

/** A fraction past nine digits cut to nine: the library reads nanoseconds, and RFC 3339 any length. */
const toNanos = (text: string) => text.replace(/(\.\d{9})\d+/u, "$1");

/** The instants text time names: years 1 to 9999 in UTC, and the instant after the last. */
const FIRST = Temporal.Instant.from("0001-01-01T00:00:00Z").epochNanoseconds / 1000n;
const END = Temporal.Instant.from("+010000-01-01T00:00:00Z").epochNanoseconds / 1000n;

/**
 * The instant the calendar library reads in a text of the grammar, as the whole microsecond it
 * falls in, from its own bigint nanoseconds (never through a float); none where it reads none.
 */
function byLibrary(text: string): bigint | undefined {
	try {
		if (!GRAMMAR.test(text)) return undefined;
		const micros = microsOf(Temporal.Instant.from(toNanos(text)));
		return micros >= FIRST && micros <= END ? micros : undefined;
	} catch {
		return undefined;
	}
}

/** The first whole microsecond at or after the instant the library reads; none where it reads none. */
function endByLibrary(text: string): bigint | undefined {
	try {
		if (!GRAMMAR.test(text)) return undefined;
		const nanos = Temporal.Instant.from(toNanos(text)).epochNanoseconds;
		const micros = microsOf({ epochNanoseconds: nanos + 999n });
		return micros >= FIRST && micros <= END ? micros : undefined;
	} catch {
		return undefined;
	}
}

describe("a text time", () => {
	it("is the instant the calendar library reads, or none where it reads none, for every text", () => {
		expect(TEXTS.filter((text) => parseTextTime(text) !== byLibrary(text))).toEqual([]);
		expect(TEXTS.filter((text) => parseTextTime(text) !== undefined).length).toBeGreaterThan(1000);
	});

	it("as a range's end is the first microsecond at or after the instant, as the library reads it", () => {
		expect(TEXTS.filter((text) => parseRangeEnd(text) !== endByLibrary(text))).toEqual([]);
	});

	it("is cut, never rounded, to the microsecond a finer fraction falls in, before 1970 too", () => {
		const five = BigInt(Date.UTC(2026, 10, 9, 5)) * 1000n;
		expect(parseTextTime("2026-11-09t05:00:00.0000019z")).toBe(five + 1n);
		expect(parseRangeEnd("2026-11-09T05:00:00.0000019Z")).toBe(five + 2n);
		expect(parseRangeEnd("2026-11-09T05:00:00.000001000Z")).toBe(five + 1n);
		expect(parseTextTime("1969-12-31T23:59:59.9999995Z")).toBe(-1n);
		expect(parseRangeEnd("1969-12-31T23:59:59.9999995Z")).toBe(0n);
	});

	it("is exact to the microsecond across years 1 to 9999, where a float is not", () => {
		// Hand-worked: 2300-01-01 is 330 years and 80 leap days, 120 530 days, after the epoch; 10000-01-01 is 2 932 897.
		const day = 86_400_000_000n;
		expect(parseTextTime("2300-01-01T00:00:00.000001Z")).toBe(120_530n * day + 1n);
		expect(parseTextTime("9999-12-31T23:59:59.999999Z")).toBe(2_932_897n * day - 1n);
		expect(parseTextTime("1600-01-01T00:00:00.000001Z")).toBe(-135_140n * day + 1n);
		expect(parseTextTime("0001-01-01T00:00:00Z")).toBe(-719_162n * day);
		expect(parseTextTime("0001-01-01T00:00:00+00:01")).toBeUndefined();
	});

	it("names no instant as a date alone, a time with no offset or seconds, a day that is not real, or year 0", () => {
		const texts = [
			"2026-11-09",
			"2026-11-09T05:00:00",
			"2026-01-01T12:30",
			"2026-02-30T00:00:00Z",
			"2026-1-01T00:00:00Z",
			"0000-12-31T23:59:59Z",
			"01/02/2026",
			"infinity",
			"soon",
		];
		expect(texts.filter((text) => parseTextTime(text) !== undefined)).toEqual([]);
	});
});

/** Temporal's half-open interval, at the precision Intl accepts. */
function lastMillis(from: string, until: string) {
	const [start, end] = [endByLibrary(from), endByLibrary(until)];
	const holds = start !== undefined && end !== undefined && end > start;
	return holds
		? Temporal.Instant.fromEpochNanoseconds((end - 1n) * 1000n).epochMilliseconds
		: undefined;
}

it("formats the millisecond of the last included microsecond as Temporal does", () => {
	const from = "0001-01-01T00:00:00Z";
	for (const to of TEXTS.filter((text) => byLibrary(text) !== undefined)) {
		expect(lastIncludedMillisecond({ from, to })).toBe(lastMillis(from, to));
	}
});

it("orders a picked date and an offset timestamp on the same clock as a query", () => {
	const zone = "America/New_York";
	const date = { from: "2026-03-08", to: "2026-03-09" };
	expect(explicitSpan(date, zone)).toEqual({
		from: parseTextTime("2026-03-08T05:00:00Z"),
		to: parseTextTime("2026-03-09T04:00:00Z"),
	});
	expect(explicitSpan({ ...date, to: "2026-03-09T05:00:00.0000001+01:00" }, zone)?.to).toBe(
		parseTextTime("2026-03-09T04:00:00.000001Z"),
	);
	for (const to of ["no date", "2026-03-08", "2026-03-08T04:59:59Z"])
		expect(explicitSpan({ ...date, to }, zone)).toBeUndefined();
});
