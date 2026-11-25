import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ChartInputError, type StackPair, stackOf } from "../src/index";

// Law: a stack made from a query's long rows (`stackOf`) holds what they say and nothing else.
// Its rows and its parts are the names the rows give, each once, in the order they first come;
// read back, every value given is at its row and part with its own text, and every pair no row
// gives is missing, never zero. Two rows for one row and part are refused, the error naming the
// second at its path and the first by its place, whatever else the rows hold.

const ROWS = ["Starter", "Growth", "Scale", "Other"];
const PARTS = ["Kept", "Paused", "Left"];

/** A row's value as a driver may send it: a number, decimal text, or none. */
const value = fc.oneof(
	fc.integer({ min: -500, max: 90_000 }),
	fc.integer({ min: 0, max: 9999 }).map((n) => `${String(n)}.50`),
	fc.constant(null),
);

const pair = fc.record(
	{
		row: fc.constantFrom(...ROWS),
		part: fc.constantFrom(...PARTS),
		value,
		text: fc.constantFrom("a", "b"),
	},
	{ requiredKeys: ["row", "part", "value"] },
);

/** Long rows, one a pair at most, in any order. */
const pairs = fc.uniqueArray(pair, {
	maxLength: 12,
	selector: (one) => `${one.row}\u0000${one.part}`,
});

/** Long rows, one of them, and a place after it where a second row for its pair goes. */
const repeated = pairs
	.filter((given) => given.length > 0)
	.chain((given) =>
		fc.record({ given: fc.constant(given), again: fc.constantFrom(...given), at: fc.nat() }),
	);

/** Every pair the stack holds a value or a text for, read back as long rows. */
function readBack(given: readonly StackPair[]): StackPair[] {
	const stack = stackOf(given);
	return stack.rows.flatMap((row, r) =>
		stack.parts.flatMap((part, p) => {
			const at = stack.values[r]?.[p] ?? null;
			const text = stack.texts?.[r]?.[p];
			const kept = given.some((one) => one.row === row.label && one.part === part.label);
			return kept
				? [{ row: row.label, part: part.label, value: at, ...(text === undefined ? {} : { text }) }]
				: [];
		}),
	);
}

/** Long rows in one order, so two lists of the same rows compare equal. */
const sorted = (list: readonly StackPair[]) =>
	list.toSorted((a, b) => (`${a.row}\u0000${a.part}` < `${b.row}\u0000${b.part}` ? -1 : 1));

/** What the stack holds for the pairs no row gives: every one missing. */
function unsaid(given: readonly StackPair[]) {
	const stack = stackOf(given);
	return stack.rows.flatMap((row, r) =>
		stack.parts.flatMap((part, p) =>
			given.some((one) => one.row === row.label && one.part === part.label)
				? []
				: [stack.values[r]?.[p]],
		),
	);
}

describe("law: a stack made from long rows holds what they say", () => {
	it("names each row and part once, in the order they first come", () => {
		fc.assert(
			fc.property(pairs, (given) => {
				const stack = stackOf(given);
				expect(stack.rows.map((row) => row.label)).toEqual([
					...new Set(given.map((one) => one.row)),
				]);
				expect(stack.parts.map((part) => part.label)).toEqual([
					...new Set(given.map((one) => one.part)),
				]);
			}),
		);
	});

	it("holds every value given at its row and part, with its text, and every other pair missing", () => {
		fc.assert(
			fc.property(pairs, (given) => {
				expect(sorted(readBack(given))).toEqual(sorted(given));
				expect(unsaid(given).filter((one) => one !== null)).toEqual([]);
			}),
		);
	});

	it("refuses a second row for one row and part, naming both", () => {
		fc.assert(
			fc.property(repeated, ({ given, again, at }) => {
				const first = given.indexOf(again);
				const place = first + 1 + (at % (given.length - first));
				const rows = [...given.slice(0, place), { ...again, value: 1 }, ...given.slice(place)];
				expect(() => stackOf(rows)).toThrow(
					new ChartInputError(
						`rows[${String(place)}]`,
						`Expected one value for each row and part; rows[${String(first)}] already gives "${again.row}" and "${again.part}".`,
					),
				);
			}),
		);
	});
});
