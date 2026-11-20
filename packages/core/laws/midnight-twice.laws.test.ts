import { describe, expect, it } from "vitest";
import { bucketLabel, bucketStart, nextBucketStart } from "../src/index";
import { at, calendarIn } from "./time-setup";

// Where a zone's clocks fall back across midnight, midnight comes twice. Each day is still one
// stretch, and every instant is in exactly one day (the bucket law in time.laws holds it in
// general; these are the cases that found it).
describe("a day where midnight comes twice", () => {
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
});
