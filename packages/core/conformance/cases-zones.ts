import { type ConformanceCase, int, q } from "./helpers";
import { ZONE_ROWS, zoneModel } from "./zone-fixture";

const fixture = { model: zoneModel, data: ZONE_ROWS };
const zone = (timezone: string) => ({ timezone, weekStart: 1, fiscalYearStartMonth: 1 }) as const;
const NEW_YORK = zone("America/New_York");
const hour = (text: string) => `${text}:00:00.000000Z`;
const time = (
	dimension: string,
	grain: "minute" | "hour" | "day" | undefined,
	from: string,
	to: string,
) => ({
	dimension: `event.${dimension}`,
	...(grain === undefined ? {} : { grain }),
	range: { from, to },
});
const count = (more: Parameters<typeof q>[2]) => q("event", ["event.count"], more);

/** Time zones: each answer worked out by hand from the comments in zone-fixture.ts. */
export const ZONE_CASES: readonly ConformanceCase[] = [
	// Range = Oct 31 00:00 EDT to Nov 3 00:00 EST. e1 is Oct 31; e2, e3 and e4 are Nov 1, a
	// 25-hour day. (A value that does not read is counted: `laws/unread.laws.test.ts`.)
	{
		name: "a fall-back day is one 25-hour bucket",
		fixture,
		calendar: NEW_YORK,
		query: count({ time: time("at", "day", "2026-10-31", "2026-11-03") }),
		expect: {
			rows: [
				["2026-10-31", int(1)],
				["2026-11-01", int(3)],
			],
		},
	},
	// The same rows by UTC days: e1, e2, e3 are Nov 1 and e4 is Nov 2.
	{
		name: "the same rows bucket by the request's zone",
		fixture,
		calendar: zone("UTC"),
		query: count({ time: time("at", "day", "2026-10-31", "2026-11-03") }),
		expect: {
			rows: [
				["2026-11-01", int(3)],
				["2026-11-02", int(1)],
			],
		},
	},
	{
		name: "repeated wall minutes are distinct instants",
		fixture,
		calendar: NEW_YORK,
		query: count({ time: time("at", "minute", "2026-11-01T05:29:59Z", "2026-11-01T06:31:00Z") }),
		expect: {
			rows: [
				["2026-11-01T05:30:00.000000Z", int(1)],
				["2026-11-01T06:30:00.000000Z", int(1)],
			],
		},
	},
	// 04:00Z is 00:00 EDT, 05:00Z the first 01:00, 06:00Z the second 01:00 (EST), 07:00Z 02:00.
	{
		name: "the repeated hour is two buckets",
		fixture,
		calendar: NEW_YORK,
		query: count({
			time: time("at", "hour", "2026-11-01T04:00:00Z", "2026-11-01T08:00:00Z"),
			fill: "zero",
		}),
		expect: {
			rows: [
				[hour("2026-11-01T04"), int(0)],
				[hour("2026-11-01T05"), int(1)],
				[hour("2026-11-01T06"), int(1)],
				[hour("2026-11-01T07"), int(0)],
			],
		},
	},
	// 05:00Z is 00:00 EST, 06:00Z 01:00 EST, 07:00Z 03:00 EDT: there is no 02:00 bucket.
	{
		name: "the skipped hour has no bucket",
		fixture,
		calendar: NEW_YORK,
		query: count({
			time: time("at", "hour", "2026-03-08T05:00:00Z", "2026-03-08T08:00:00Z"),
			fill: "zero",
		}),
		expect: {
			rows: [
				[hour("2026-03-08T05"), int(0)],
				[hour("2026-03-08T06"), int(0)],
				[hour("2026-03-08T07"), int(1)],
			],
		},
	},
	// Mar 7 00:00 EST to Mar 9 00:00 EDT. e6 is one second before Mar 8; e5 is on Mar 8, a
	// 23-hour day.
	{
		name: "a spring-forward day is one 23-hour bucket",
		fixture,
		calendar: NEW_YORK,
		query: count({ time: time("at", "day", "2026-03-07", "2026-03-09"), fill: "zero" }),
		expect: {
			rows: [
				["2026-03-07", int(1)],
				["2026-03-08", int(1)],
			],
		},
	},
	// Kathmandu is UTC+05:45. e2 at 05:30Z is 11:15 local, in the hour from 05:15Z; e3 at
	// 06:30Z is 12:15 local, in the hour from 06:15Z.
	{
		name: "hours start at a quarter past in a +05:45 zone",
		fixture,
		calendar: zone("Asia/Kathmandu"),
		query: count({ time: time("at", "hour", "2026-11-01T05:00:00Z", "2026-11-01T07:00:00Z") }),
		expect: {
			rows: [
				["2026-11-01T05:15:00.000000Z", int(1)],
				["2026-11-01T06:15:00.000000Z", int(1)],
			],
		},
	},
	// Now is Nov 2 07:00 EST, so the current day starts Nov 2 05:00Z and the last two complete
	// days are Oct 31 (24 hours) and Nov 1 (25 hours).
	{
		name: "a relative range across a clock change",
		fixture,
		calendar: NEW_YORK,
		now: "2026-11-02T12:00:00Z",
		query: count({
			time: {
				dimension: "event.at",
				grain: "day",
				range: { last: 2, unit: "day", includeCurrent: false },
			},
			fill: "zero",
		}),
		expect: {
			rows: [
				["2026-10-31", int(1)],
				["2026-11-01", int(3)],
			],
		},
	},
	// e2 and e3 both store 01:30 on Nov 1, which happened twice. "earlier" reads both as
	// 05:30Z (EDT); "later" as 06:30Z (EST); "exclude" leaves both out and counts them
	// (`unread`), as do the rows of a skipped time "exclude" leaves out.
	{
		name: "a naive repeated time read as the earlier instant",
		fixture,
		calendar: NEW_YORK,
		query: count({
			time: time("wallEarlier", "hour", "2026-11-01T04:00:00Z", "2026-11-01T08:00:00Z"),
		}),
		expect: { rows: [[hour("2026-11-01T05"), int(2)]] },
	},
	{
		name: "a naive repeated time read as the later instant",
		fixture,
		calendar: NEW_YORK,
		query: count({
			time: time("wallLater", "hour", "2026-11-01T04:00:00Z", "2026-11-01T08:00:00Z"),
		}),
		expect: { rows: [[hour("2026-11-01T06"), int(2)]] },
	},
	{
		name: "a naive repeated time excluded",
		fixture,
		calendar: NEW_YORK,
		query: count({
			time: time("wallExclude", undefined, "2026-11-01T04:00:00Z", "2026-11-01T08:00:00Z"),
		}),
		// The "exclude" column leaves out e2 and e3 (repeated) and e5 (skipped), counted.
		expect: { rows: [[int(0)]], unread: [{ source: "event", column: "wall", count: 3 }] },
	},
	// e5 stores 02:30 on Mar 8, which never happened. shift_forward reads it as 03:30 EDT,
	// 07:30Z, as Postgres does; exclude drops it.
	{
		name: "a naive skipped time shifted forward",
		fixture,
		calendar: NEW_YORK,
		query: count({
			time: time("wallEarlier", undefined, "2026-03-08T07:00:00Z", "2026-03-08T08:00:00Z"),
		}),
		expect: { rows: [[int(1)]] },
	},
	{
		name: "a naive skipped time excluded",
		fixture,
		calendar: NEW_YORK,
		query: count({
			time: time("wallExclude", undefined, "2026-03-08T07:00:00Z", "2026-03-08T08:00:00Z"),
		}),
		// The "exclude" column leaves out e2 and e3 (repeated) and e5 (skipped), counted.
		expect: { rows: [[int(0)]], unread: [{ source: "event", column: "wall", count: 3 }] },
	},
	// A date is a calendar day, so Tokyo and Los Angeles see the same buckets.
	{
		name: "a date never shifts, in Tokyo",
		fixture,
		calendar: zone("Asia/Tokyo"),
		query: count({ time: time("day", "day", "2026-11-01", "2026-11-03") }),
		expect: {
			rows: [
				["2026-11-01", int(3)],
				["2026-11-02", int(1)],
			],
		},
	},
	{
		name: "a date never shifts, in Los Angeles",
		fixture,
		calendar: zone("America/Los_Angeles"),
		query: count({ time: time("day", "day", "2026-11-01", "2026-11-03") }),
		expect: {
			rows: [
				["2026-11-01", int(3)],
				["2026-11-02", int(1)],
			],
		},
	},
	{
		name: "a date has no hours",
		fixture,
		calendar: NEW_YORK,
		query: count({ time: time("day", "hour", "2026-11-01", "2026-11-03") }),
		expect: { error: "GRAIN_INVALID" },
	},
	{
		name: "an unknown zone is refused",
		fixture,
		calendar: zone("Mars/Olympus"),
		query: count({ time: time("at", "day", "2026-11-01T00:00:00Z", "2026-11-03T00:00:00Z") }),
		expect: { error: "ZONE_UNKNOWN" },
	},
	{
		name: "a fiscal year cannot start in month 13",
		fixture,
		calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 13 },
		query: count({ time: time("at", "day", "2026-11-01", "2026-11-03") }),
		expect: { error: "CALENDAR_INVALID" },
	},
];
