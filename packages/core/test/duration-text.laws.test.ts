import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { numberWriters } from "../src/index";

// Laws of a duration written as it is read, in its two largest units ("7m 51s", "1h 35m").

const en = numberWriters()("en-US");
const DURATION = { format: "duration" as const };
const ORDER = ["d", "h", "m", "s"] as const;
const LENGTHS = [86_400, 3600, 60, 1] as const;

type Part = { count: number; at: number };

/** The parts of a written duration: each count and its unit's place in ORDER. */
const partsOf = (text: string): Part[] =>
	[...text.replace("−", "").matchAll(/(\d+)([dhms])/gu)].map((match) => ({
		count: Number(match[1]),
		at: ORDER.indexOf(match[2] as (typeof ORDER)[number]),
	}));
const lengthAt = (at: number) => LENGTHS[Math.min(Math.max(at, 0), LENGTHS.length - 1)] as number;
const secondsOf = (parts: Part[]) =>
	parts.reduce((sum, part) => sum + part.count * lengthAt(part.at), 0);
/** The unit below the first part's, or a second: how much a cut may leave off. */
const cutOf = (parts: Part[]) => lengthAt((parts[0]?.at ?? 3) + 1);
/** Each part's length, against the length of the unit above it (a day has none above). */
const fits = (parts: Part[]) =>
	parts.map((part) => ({
		size: part.count * lengthAt(part.at),
		above: part.at === 0 ? Number.POSITIVE_INFINITY : lengthAt(part.at - 1),
	}));

// Any length of time, and lengths just either side of whole units (one most of all), where rounding
// carries: an hour carries from 3,599.5 seconds.
const secondsArb = fc.oneof(
	fc.integer({ min: 1, max: 400 * 86_400 }),
	fc.double({ min: 1, max: 400 * 86_400, noNaN: true }),
	fc
		.tuple(
			fc.integer({ min: 0, max: LENGTHS.length - 2 }),
			fc.oneof(fc.constant(1), fc.integer({ min: 2, max: 30 })),
			fc.double({ min: -0.6, max: 0.6, noNaN: true }),
		)
		.map(([at, count, off]) => Math.max(1, lengthAt(at) * count + off * lengthAt(at + 2))),
);

/** Just under a minute, an hour and a day: each rounds up into the unit above. */
const BOUNDARIES: [number][] = [[59.6], [3599.7], [86_399.9], [86_370]];

describe("a duration in its two largest units", () => {
	it("reads back cut, as a clock reads: never past its nearest second, short by under its smaller unit", () => {
		fc.assert(
			fc.property(secondsArb, (seconds) => {
				const parts = partsOf(en.text(seconds, DURATION));
				const short = Math.round(seconds) - secondsOf(parts);
				expect(short).toBeGreaterThanOrEqual(0);
				expect(short).toBeLessThan(cutOf(parts));
			}),
		);
	});

	it("cuts the units under its second one, never rounds them up", () => {
		expect(en.text(86_400 + 13 * 3600 + 40 * 60, DURATION)).toBe("1d 13h");
		expect(en.text(3600 + 29 * 60 + 59, DURATION)).toBe("1h 29m");
		expect(en.text(59.6, DURATION)).toBe("1m");
	});

	it("has one or two parts, largest first, in units next to each other", () => {
		fc.assert(
			fc.property(secondsArb, (seconds) => {
				const at = partsOf(en.text(seconds, DURATION)).map((part) => part.at);
				expect([1, 2]).toContain(at.length);
				expect(at.slice(1)).toEqual(at.slice(0, -1).map((index) => index + 1));
			}),
		);
	});

	it("carries every part that fills the unit above into it: never 60m or 24h", () => {
		fc.assert(
			fc.property(secondsArb, (seconds) => {
				for (const { size, above } of fits(partsOf(en.text(seconds, DURATION)))) {
					expect(size).toBeLessThan(above);
				}
			}),
			{ examples: BOUNDARIES },
		);
	});

	it("writes every size in one style, a second and under alike", () => {
		expect([0.04, 0.4, 0.999, 1, 1.4].map((seconds) => en.text(seconds, DURATION))).toEqual([
			"0.04s",
			"0.4s",
			"1s",
			"1s",
			"1s",
		]);
		expect(en.text(0, DURATION)).toBe("0s");
	});

	it("joins its two units as the language joins them", () => {
		const ja = numberWriters()("ja-JP");
		expect(ja.text(471, DURATION)).not.toContain(" ");
		expect(en.text(471, DURATION)).toBe("7m 51s");
	});

	it("writes a negative as its size with a minus", () => {
		fc.assert(
			fc.property(secondsArb, (seconds) => {
				expect(en.text(-seconds, DURATION)).toBe(`−${en.text(seconds, DURATION)}`);
			}),
		);
	});
});
