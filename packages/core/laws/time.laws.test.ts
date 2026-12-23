import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	bucketLabel,
	type Calendar,
	formatTextTime,
	type Grain,
	type Micros,
	parseTextTime,
} from "../src/index";
import { bucketStart, nextBucketStart } from "../src/time/bucket";
import { MICROS_PER_HOUR } from "../src/time/instant";
import { resolveRange } from "../src/time/range";
import { Temporal, zonedAt } from "../src/time/temporal";
import {
	anyInstant,
	at,
	calendar,
	calendarIn,
	grain,
	instant,
	RUNS,
	WHOLE_HOUR_SHIFTS,
	ZONES,
} from "./time-setup";

describe("buckets in every zone", () => {
	it("put each instant in exactly one bucket: one that starts at or before it and ends after it", () => {
		fc.assert(
			fc.property(instant, grain, calendar, (t, g, cal) => {
				const start = bucketStart(t, g, cal);
				const next = nextBucketStart(start, g, cal);
				return start <= t && t < next;
			}),
			RUNS,
		);
	});

	it("tile time: a bucket's start and the next bucket's start are both bucket starts", () => {
		fc.assert(
			fc.property(instant, grain, calendar, (t, g, cal) => {
				const start = bucketStart(t, g, cal);
				const next = nextBucketStart(start, g, cal);
				return bucketStart(start, g, cal) === start && bucketStart(next, g, cal) === next;
			}),
			RUNS,
		);
	});

	// Found by the law above on CI: Lord Howe's clocks fall back 30 minutes at 2051-04-01T15:00Z.
	// A clock change starts a bucket, so 15:00Z to 15:30Z is its own hour.
	it("start a new hour bucket at a 30-minute clock change", () => {
		const lordHowe = calendarIn("Australia/Lord_Howe");
		expect(bucketStart(at("2051-04-01T15:10:00Z"), "hour", lordHowe)).toBe(
			at("2051-04-01T15:00:00Z"),
		);
		expect(nextBucketStart(at("2051-04-01T14:00:00Z"), "hour", lordHowe)).toBe(
			at("2051-04-01T15:00:00Z"),
		);
		expect(nextBucketStart(at("2051-04-01T15:00:00Z"), "hour", lordHowe)).toBe(
			at("2051-04-01T15:30:00Z"),
		);
	});

	// Found by the law below on a random run: St John's set its clocks back two hours at 00:01
	// local on 30 Oct 1988. The wall hour after the change starts where the hour before did, so
	// the change sits inside one real hour, not a minute and then 59.
	it("keep a whole-hour change at 00:01 inside one hour bucket", () => {
		const stJohns = calendarIn("America/St_Johns");
		const change = 594_178_260_000_000n;
		const start = bucketStart(change, "hour", stJohns);
		expect(start).toBe(change - 60_000_000n);
		expect(nextBucketStart(start, "hour", stJohns) - start).toBe(MICROS_PER_HOUR);
	});

	// Found by the first law on CI: St John's set its clocks back an hour at 00:01 local on
	// 1 Nov 2009, so midnight came twice and the hour between is 31 Oct again. The day starts at
	// the later midnight: 31 Oct is one stretch of 25 hours, with the minute after the first
	// midnight in it, and no two days overlap.
	it("start a day at the later midnight when the clocks fall back across it", () => {
		const stJohns = calendarIn("America/St_Johns");
		const october31 = at("2009-10-31T02:30:00Z");
		const november1 = at("2009-11-01T03:30:00Z");
		expect(bucketStart(at("2009-11-01T02:31:00Z"), "day", stJohns)).toBe(october31);
		expect(bucketStart(at("2009-11-01T02:30:30Z"), "day", stJohns)).toBe(october31);
		expect(nextBucketStart(october31, "day", stJohns)).toBe(november1);
		expect(bucketStart(november1, "day", stJohns)).toBe(november1);
		expect(bucketLabel(at("2009-11-01T02:30:30Z"), "day", stJohns)).toBe("2009-10-31");
	});

	// Havana sets its clocks back from 01:00 to 00:00, so midnight comes twice there too, but
	// both are 1 Nov: the day starts at the first.
	it("start a day at the first midnight when both midnights are that day's", () => {
		const havana = calendarIn("America/Havana");
		expect(bucketStart(at("2026-11-01T05:30:00Z"), "day", havana)).toBe(at("2026-11-01T04:00:00Z"));
		expect(nextBucketStart(at("2026-10-31T04:00:00Z"), "day", havana)).toBe(
			at("2026-11-01T04:00:00Z"),
		);
	});

	it("give every instant of a bucket its label, and the next bucket a later one", () => {
		fc.assert(
			fc.property(instant, grain, calendar, (t, g, cal) => {
				const start = bucketStart(t, g, cal);
				const next = nextBucketStart(start, g, cal);
				const label = bucketLabel(t, g, cal);
				return (
					bucketLabel(start, g, cal) === label &&
					bucketLabel(next - 1n, g, cal) === label &&
					bucketLabel(next, g, cal) > label
				);
			}),
			RUNS,
		);
	});

	it("start each day bucket at the first instant of its local date, the next at the next date's", () => {
		fc.assert(
			fc.property(instant, fc.constantFrom(...ZONES), (t, zone) => {
				const cal = calendarIn(zone);
				const start = bucketStart(t, "day", cal);
				const next = nextBucketStart(start, "day", cal);
				const date = zonedAt(start, zone).toPlainDate();
				const first = Temporal.PlainDate.compare(zonedAt(start - 1n, zone).toPlainDate(), date) < 0;
				const following = zonedAt(next, zone)
					.toPlainDate()
					.equals(date.add({ days: 1 }));
				return first && (following || zone === "Pacific/Apia");
			}),
			RUNS,
		);
	});

	it("keep an hour bucket one real hour wherever clocks move by whole hours", () => {
		fc.assert(
			fc.property(instant, fc.constantFrom(...WHOLE_HOUR_SHIFTS), (t, zone) => {
				const cal = calendarIn(zone);
				const start = bucketStart(t, "hour", cal);
				return nextBucketStart(start, "hour", cal) - start === MICROS_PER_HOUR;
			}),
			RUNS,
		);
	});
});

describe("text time", () => {
	// Exact to the microsecond over the whole documented range: a float microsecond is not past
	// about 2255.
	it("writes and reads back every instant of years 1 to 9999, to the microsecond", () => {
		fc.assert(
			fc.property(anyInstant, (t) => {
				const text = formatTextTime(t);
				const library = Temporal.Instant.from(text).epochNanoseconds;
				return parseTextTime(text) === t && library === t * 1000n;
			}),
			{ numRuns: 10_000 },
		);
	});

	it("buckets every instant of years 1 to 9999 in the bucket that holds it", () => {
		fc.assert(
			fc.property(anyInstant, grain, fc.constantFrom(...ZONES), (t, g, zone) => {
				const cal = calendarIn(zone);
				const start = bucketStart(t, g, cal);
				return start <= t && t < nextBucketStart(start, g, cal);
			}),
			RUNS,
		);
	});
});

describe("relative ranges", () => {
	const complete = (t: Micros, unit: Grain, last: number, cal: Calendar) =>
		resolveRange({ last, unit, includeCurrent: false }, t, cal);

	it("cover exactly n complete units, the last ending where the current one starts", () => {
		fc.assert(
			fc.property(
				instant,
				grain,
				fc.integer({ min: 1, max: 14 }),
				calendar,
				(now, unit, last, cal) => {
					const span = complete(now, unit, last, cal);
					if (span === undefined || cal.timezone === "Pacific/Apia") return true;
					let count = 0;
					for (let s = span.from; s < span.to; s = nextBucketStart(s, unit, cal)) count++;
					return count === last && span.to === bucketStart(now, unit, cal);
				},
			),
			{ numRuns: 1000 },
		);
	});

	it("start the last 7 days at local midnight in the calendar's zone", () => {
		const now = at("2026-11-11T15:30:00Z");
		expect(complete(now, "day", 7, calendarIn("America/New_York"))).toEqual({
			from: at("2026-11-04T05:00:00Z"),
			to: at("2026-11-11T05:00:00Z"),
		});
		expect(complete(now, "day", 14, calendarIn("America/New_York"))?.from).toBe(
			at("2026-10-28T04:00:00Z"),
		);
	});

	it("roll back from the end of this minute, or of today, wherever the unit starts", () => {
		const now = at("2026-11-11T15:42:30Z");
		const rolled = (last: number, unit: Grain, includeCurrent = true) =>
			resolveRange(
				{ last, unit, includeCurrent, rolling: true },
				now,
				calendarIn("America/New_York"),
			);
		expect(rolled(1, "hour")).toEqual({
			from: at("2026-11-11T14:43:00Z"),
			to: at("2026-11-11T15:43:00Z"),
		});
		expect(rolled(1, "hour", false)).toEqual({
			from: at("2026-11-11T14:42:00Z"),
			to: at("2026-11-11T15:42:00Z"),
		});
		expect(rolled(1, "week")?.from).toBe(at("2026-11-05T05:00:00Z"));
		// Midnight before the clocks fell back on November 1.
		expect(rolled(1, "month")?.from).toBe(at("2026-10-12T04:00:00Z"));
	});

	it("roll back to a day's own start where the clocks made two midnights", () => {
		// Newfoundland fell back at 00:01 on October 25, 1987, to 23:01 the day before.
		const cal = calendarIn("America/St_Johns");
		const now = at("1987-11-26T12:00:00Z");
		const day = { last: 32, unit: "day", includeCurrent: false } as const;
		expect(resolveRange({ ...day, rolling: true }, now, cal)).toEqual(resolveRange(day, now, cal));
	});

	it("roll over days and minutes as the same range that is not rolling", () => {
		fc.assert(
			fc.property(
				instant,
				fc.constantFrom<Grain>("minute", "day"),
				fc.integer({ min: 1, max: 60 }),
				fc.boolean(),
				calendar,
				(now, unit, last, includeCurrent, cal) => {
					const range = { last, unit, includeCurrent };
					expect(resolveRange({ ...range, rolling: true }, now, cal)).toEqual(
						resolveRange(range, now, cal),
					);
				},
			),
			RUNS,
		);
	});

	it("read an explicit date end as that day's first instant in the zone", () => {
		expect(
			resolveRange({ from: "2026-03-01", to: "2026-04-01" }, 0n, calendarIn("Europe/London")),
		).toEqual({ from: at("2026-03-01T00:00:00Z"), to: at("2026-03-31T23:00:00Z") });
	});
});
