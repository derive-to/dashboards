import { parseTextTime } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { millisOfText } from "../src/text-time";

// A bucket's edges come as text time. Core reads text time with Temporal, on the server; a chart
// in a browser reads it with the same grammar and `Date`, so a tile brings no calendar library
// to the page. Core owns the grammar. This law holds the browser's reader to core's on every
// text of a small world: days that are and are not real, both separators, clock times in and
// out of range, every length of fraction, and offsets at and past their limits.

const DAYS = [
	"2026-11-09",
	"2024-02-29",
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
	"9999-12-31",
];
const BETWEEN = ["T", " ", "t", ""];
const CLOCKS = ["00:00:00", "05:00:00", "23:59:59", "24:00:00", "12:60:00", "12:00:60"];
const FRACTIONS = ["", ".0", ".5", ".123", ".123456", ".000001", ".999999", ".1234567", "."];
const ZONES = [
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

/** Core's reading of a text time, in milliseconds as a chart places it. */
function coreMillis(text: string): number | undefined {
	const micros = parseTextTime(text);
	return micros === undefined ? undefined : micros / 1000;
}

describe("a text time read in a browser", () => {
	it("is the instant core reads, or none where core reads none, for every text", () => {
		const differ = TEXTS.filter((text) => millisOfText(text) !== coreMillis(text));
		expect(differ).toEqual([]);
		expect(TEXTS.filter((text) => millisOfText(text) !== undefined).length).toBeGreaterThan(1000);
	});

	it("reads a bucket's edge as core writes it, to the microsecond", () => {
		expect(millisOfText("2026-11-09T05:00:00.000000Z")).toBe(Date.UTC(2026, 10, 9, 5));
		expect(millisOfText("2026-11-09T05:00:00.000250Z")).toBe(Date.UTC(2026, 10, 9, 5) + 0.25);
		expect(millisOfText("2026-11-09 00:00:00-05:00")).toBe(Date.UTC(2026, 10, 9, 5));
	});

	it("reads no instant in a date alone, a time with no offset, or a day that is not real", () => {
		const texts = ["2026-11-09", "2026-11-09T05:00:00", "2026-02-30T00:00:00Z", "soon"];
		expect(texts.filter((text) => millisOfText(text) !== undefined)).toEqual([]);
	});
});
