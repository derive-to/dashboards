import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { OpenedMark } from "../src/drill/props";
import { besideOf, lineMarks } from "../src/drill/siblings";

// Laws of the marks beside a drill's own, in any order a renderer says: a renderer may read a
// mark twice (a bar's segment and its legend row) and may mix lines.

const ANSWER = { rows: [], drill: undefined };

const markArb: fc.Arbitrary<OpenedMark> = fc.record({
	row: fc.oneof(
		fc.integer({ min: 0, max: 5 }),
		fc.integer({ min: 0, max: 2 }).map((whole) => ({ whole })),
	),
	entry: fc.constantFrom(undefined, "m1", "m2"),
});
const orderArb = fc.array(markArb, { maxLength: 14 });
const entryArb = fc.constantFrom(undefined, "m1", "m2");

const ofLine = (mark: OpenedMark, entry: string | undefined) =>
	mark.entry === undefined || entry === undefined || mark.entry === entry;
const keyOf = (mark: OpenedMark, entry: string | undefined) =>
	JSON.stringify([mark.row, entry === undefined ? mark.entry : undefined]);

describe("the marks beside a drill's own, in any order", () => {
	it("count each place once, in the renderer's order, and leave out no mark of the line", () => {
		fc.assert(
			fc.property(orderArb, entryArb, (order, entry) => {
				const list = lineMarks({ answer: ANSWER, entry, order });
				const keys = list.map((mark) => keyOf(mark, entry));
				expect(new Set(keys).size).toBe(keys.length);
				// The renderer's order: each mark at its first place in it.
				const firsts = order
					.filter((mark) => ofLine(mark, entry))
					.filter(
						(mark, i, all) =>
							all.findIndex((one) => keyOf(one, entry) === keyOf(mark, entry)) === i,
					);
				expect(list).toEqual(firsts);
			}),
		);
	});

	it("put a mark of the list at its own place, as one of at least two", () => {
		fc.assert(
			fc.property(orderArb, fc.nat(), (order, pick) => {
				const mark = order[pick % Math.max(1, order.length)];
				fc.pre(mark !== undefined);
				const beside = besideOf({ answer: ANSWER, mark, order });
				const list = lineMarks({ answer: ANSWER, entry: mark.entry, mark, order });
				fc.pre(beside !== undefined);
				expect(beside?.list.length).toBeGreaterThanOrEqual(2);
				expect(beside?.list).toEqual(list);
				expect(JSON.stringify(beside?.list[beside.at]?.row)).toBe(JSON.stringify(mark.row));
			}),
		);
	});
});
