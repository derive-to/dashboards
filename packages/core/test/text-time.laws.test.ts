import { describe, expect, it } from "vitest";
import { lastIncludedMillisecond, parseTextTime } from "../src/index";
import { Temporal } from "../src/time/temporal";

// Text time is read with its grammar and whole-number arithmetic, so a browser reads a bucket's
// edge without a calendar library. The calendar library is the oracle: this law holds the
// reader to it on every text of a small world: days that are and are not real, both
// separators, clock times in and out of range, every length of fraction, and offsets at and
// past their limits.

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
const FRACTIONS = ["", ".0", ".5", ".123", ".123456", ".000001", ".999999", ".1234567", "."];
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
	/^\d{4}-\d{2}-\d{2}[T ]([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,6})?(Z|[+-](0\d|1[0-3])(:[0-5]\d)?|[+-]14(:00)?)$/u;

/** The instants text time names: years 1 to 9999 in UTC, and the instant after the last. */
const FIRST = Temporal.Instant.from("0001-01-01T00:00:00Z").epochNanoseconds / 1000n;
const END = Temporal.Instant.from("+010000-01-01T00:00:00Z").epochNanoseconds / 1000n;

/**
 * The instant the calendar library reads in a text of the grammar, as exact whole microseconds
 * from its own bigint nanoseconds (never through a float); none where it reads none.
 */
function byLibrary(text: string): bigint | undefined {
	try {
		if (!GRAMMAR.test(text)) return undefined;
		const micros = Temporal.Instant.from(text).epochNanoseconds / 1000n;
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

	it("is read to the microsecond, whatever its offset", () => {
		const five = BigInt(Date.UTC(2026, 10, 9, 5)) * 1000n;
		expect(parseTextTime("2026-11-09T05:00:00.000000Z")).toBe(five);
		expect(parseTextTime("2026-11-09T05:00:00.000250Z")).toBe(five + 250n);
		expect(parseTextTime("2026-11-09 00:00:00-05:00")).toBe(five);
		expect(parseTextTime("2026-11-09 00:00:00-05")).toBe(five);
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

	it("names no instant as a date alone, a time with no offset, or a day that is not real", () => {
		const texts = ["2026-11-09", "2026-11-09T05:00:00", "2026-02-30T00:00:00Z", "soon"];
		expect(texts.filter((text) => parseTextTime(text) !== undefined)).toEqual([]);
	});
});

/** Temporal's half-open interval, at the precision Intl accepts. */
function lastMillis(from: string, until: string) {
	const end = Temporal.Instant.from(until);
	return Temporal.Instant.compare(end, from) > 0
		? end.subtract({ microseconds: 1 }).epochMilliseconds
		: undefined;
}

it("formats the millisecond of the last included microsecond as Temporal does", () => {
	const from = "0001-01-01T00:00:00Z";
	for (const to of TEXTS.filter((text) => byLibrary(text) !== undefined)) {
		expect(lastIncludedMillisecond({ from, to })).toBe(lastMillis(from, to));
	}
});
