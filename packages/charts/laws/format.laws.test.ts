import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arrowed, changeWritten, measure as measureOf, topAsWritten } from "../src/data/format";
import { measures, numbers, pointsWriters } from "./arbitraries";
import { wayAsWritten } from "./scene-reads";

/**
 * One rule writes a change and reads the way it went, for every kind. A share's change, given a
 * host's way of writing points, is that size with no sign, and went the way it moved unless its
 * points read as the points of none. A share's change with no way to write points is not
 * written, and went the way its two values read. Any other measure's change is the kind's own.
 * An arrow goes before its text, and no change has none. And one rule picks every "highest":
 * the largest of two things or more, as they are written, among those that may be named.
 */

/** Two shares as data has them, or as close together as a reader cannot tell apart. */
const ends = fc.oneof(
	fc.record({ from: numbers, to: numbers }),
	fc
		.record({
			from: fc.double({ min: 0, max: 1, noNaN: true }),
			by: fc.double({ min: -0.01, max: 0.01, noNaN: true }),
		})
		.map(({ from, by }) => ({ from, to: from + by })),
);

/** What the kind writes a change as when the measure is not a share: something no rule makes. */
const OWN = { text: "the kind's own", sign: 7 };

describe("a change, as it is written", () => {
	it("of a share, given points, is the size with no sign, and no change when its points read as none or its two values read alike", () => {
		fc.assert(
			fc.property(ends, measures, pointsWriters, ({ from, to }, measure, points) => {
				const share = { ...measure, share: true };
				const written = changeWritten({ from, to }, share, { points, own: () => OWN });
				const owed = {
					text: points(Math.abs(to - from)),
					sign: wayAsWritten(from, to, share, points),
				};
				expect(written).toEqual(owed);
			}),
		);
	});

	it("of a share, with no points, is not written, and went the way its two values read", () => {
		fc.assert(
			fc.property(ends, measures, ({ from, to }, measure) => {
				const share = { ...measure, share: true };
				const written = changeWritten({ from, to }, share, { points: undefined, own: () => OWN });
				expect(written).toEqual({ text: undefined, sign: wayAsWritten(from, to, share) });
			}),
		);
	});

	it("of any other measure is the kind's own", () => {
		fc.assert(
			fc.property(
				ends,
				measures,
				fc.option(pointsWriters, { nil: undefined }),
				(two, measure, points) => {
					const { share: _share, ...plain } = measure;
					expect(changeWritten(two, plain, { points, own: () => OWN })).toEqual(OWN);
				},
			),
		);
	});

	it("has its arrow before it, up or down, and none for no change", () => {
		fc.assert(
			fc.property(fc.integer({ min: -3, max: 3 }), fc.string(), (sign, text) => {
				const owed = [`↓ ${text}`, text, `↑ ${text}`][Math.sign(sign) + 1];
				expect(arrowed(sign, text)).toBe(owed);
			}),
		);
	});
});

/** Some numbered things, and from which place on they may be named. */
const things = fc.record({
	values: fc.array(numbers, { maxLength: 8 }),
	from: fc.integer({ min: 0, max: 3 }),
});

/**
 * The place of the thing owed as the top, worked out apart from the rule: none of fewer than
 * two things; none when nothing may be named; none when the two largest that may be named read
 * alike; else the largest of them.
 */
function topOwed(values: readonly number[], from: number, text: (value: number) => string) {
	const named = values.map((value, at) => ({ value, at })).filter(({ at }) => at >= from);
	const [first, second] = named.toSorted((a, b) => b.value - a.value);
	const tied = second !== undefined && text(second.value) === text(first?.value ?? Number.NaN);
	return values.length < 2 || tied ? undefined : first?.at;
}

describe("the top of some things, as they are written", () => {
	it("is none of one thing alone and none among equals; else the largest that may be named", () => {
		fc.assert(
			fc.property(things, measures, ({ values, from }, measure) => {
				const top = topAsWritten(
					values.map((value, at) => ({ value, at })),
					(thing) => thing.value,
					measure.text,
					(thing) => thing.at >= from,
				);
				expect(top?.at).toBe(topOwed(values, from, measure.text));
			}),
		);
	});
});

describe("a plain number, as it is written", () => {
	it("is never written as zero is unless it is zero, in full or on an axis: a small value keeps its first figures", () => {
		const plain = measureOf("Value");
		const zero = [plain.text(0), plain.tick(0)];
		fc.assert(
			fc.property(
				fc.double({ noNaN: true, noDefaultInfinity: true }).filter((value) => value !== 0),
				(value) => {
					expect(zero).not.toContain(plain.text(value));
					expect(zero).not.toContain(plain.tick(value));
				},
			),
		);
	});
});
