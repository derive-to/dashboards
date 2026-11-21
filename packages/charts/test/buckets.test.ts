import { describe, expect, it, vi } from "vitest";
import { measure, timeBuckets } from "../src/index";

// One case for each rule the calendar keeps in making buckets that a law over all data cannot
// say: how months are stepped from a late day, and which buckets the data covers only part of.

describe("months from a late day", () => {
	it("are each held to the last day of a shorter month, none skipped", () => {
		const { buckets } = timeBuckets("2025-01-31", { grain: "month", count: 3 });
		expect(buckets.map((b) => b.label)).toEqual(["2025-01-31", "2025-02-28", "2025-03-31"]);
	});
});

/** What each bucket's data covers only part of, "" for a whole one. */
const partsOf = (buckets: readonly { partial?: string }[]) =>
	buckets.map((bucket) => bucket.partial ?? "");

describe("a late start", () => {
	it.each([
		["alone: the first starts part of the way in", 3, { late: true }, ["start", "", ""]],
		[
			"with a running last: each at its own end",
			3,
			{ late: true, running: true },
			["start", "", "end"],
		],
		[
			"on one bucket that is still running: both its ends",
			1,
			{ late: true, running: true },
			["both"],
		],
		["not asked for: every bucket whole", 3, {}, ["", "", ""]],
	])("%s", (_name, count, how, partial) => {
		const { buckets } = timeBuckets("2026-01-01", { grain: "month", count, ...how });
		expect(partsOf(buckets)).toEqual(partial);
	});
});

const signups = { signups: measure("Signups") };

/** Two months of buckets from September holding rows, in a zone when one is given. */
const valuesOf = (rows: { d?: unknown; signups: unknown }[], timezone?: string) =>
	timeBuckets("2026-09-01", {
		grain: "month",
		count: 2,
		rows,
		at: "d",
		series: signups,
		...(timezone === undefined ? {} : { timezone }),
	}).series[0]?.values;

describe("a zone", () => {
	it("puts the same rows in the same buckets whatever zone the process runs in", () => {
		const rows = [{ d: "2026-09-30T23:30:00", signups: 5 }];
		const seen = ["UTC", "Asia/Tokyo", "America/Los_Angeles"].map((zone) => {
			vi.stubEnv("TZ", zone);
			return [valuesOf(rows), valuesOf(rows, "America/New_York")];
		});
		vi.unstubAllEnvs();
		expect(seen).toEqual(
			seen.map(() => [
				[5, null],
				[5, null],
			]),
		);
	});

	it("reads New York rows from September 30 in September", () => {
		const rows = [
			{ d: "2026-09-30T22:00:00-04:00", signups: 5 },
			{ d: "2026-10-01 00:30:00", signups: 7 },
		];
		expect(valuesOf(rows, "America/New_York")).toEqual([5, 7]);
		const [first] = timeBuckets("2026-09-01", {
			grain: "month",
			count: 1,
			timezone: "America/New_York",
		}).buckets;
		expect(first).toMatchObject({
			label: "2026-09-01",
			from: Date.parse("2026-09-01T04:00:00Z"),
			to: Date.parse("2026-10-01T04:00:00Z"),
		});
	});

	it("is refused when the runtime does not know it", () => {
		expect(() => valuesOf([], "Mars/Olympus")).toThrow(
			expect.objectContaining({ field: "timezone" }),
		);
	});
});

describe("a refused row", () => {
	it("missing its date is told the field is missing, at its path", () => {
		expect(() => valuesOf([{ signups: 5 }])).toThrow(
			expect.objectContaining({ field: "rows[0].d", message: expect.stringMatching(/missing/u) }),
		);
	});

	it("dated by a bare number is told to send a Date or text, not read as epoch milliseconds", () => {
		expect(() => valuesOf([{ d: Date.parse("2026-09-02"), signups: 5 }])).toThrow(
			expect.objectContaining({ field: "rows[0].d", message: expect.stringMatching(/a Date/u) }),
		);
	});

	it("is not a reason to draw nothing when the series names a field no row has", () => {
		const series = { sigups: measure("Signups") } as Record<string, ReturnType<typeof measure>>;
		const rows: Record<string, unknown>[] = [{ d: "2026-09-02", signups: 5 }];
		expect(() =>
			timeBuckets("2026-09-01", { grain: "month", count: 2, rows, at: "d", series }),
		).toThrow(expect.objectContaining({ field: "series.sigups" }));
	});

	it("with a bigint value is told to convert it to a number", () => {
		expect(() => valuesOf([{ d: "2026-09-01", signups: 5n }])).toThrow(
			expect.objectContaining({
				field: "rows[0].signups",
				message: expect.stringMatching(/bigint/u),
			}),
		);
	});
});
