import { describe, expect, it } from "vitest";
import { timeBuckets } from "../src/index";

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
