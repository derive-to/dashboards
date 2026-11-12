import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fold, foldingPairs } from "../src/index";

describe("Unicode simple case folding", () => {
	it("is idempotent on every code point the table changes", () => {
		const unstable = foldingPairs().filter(
			([, to]) => fold(String.fromCodePoint(to)) !== String.fromCodePoint(to),
		);
		expect(unstable).toEqual([]);
	});

	it("never changes the number of code points", () => {
		fc.assert(
			fc.property(
				fc.string({ unit: "binary" }),
				(text) => Array.from(fold(text)).length === Array.from(text).length,
			),
		);
	});

	it("is idempotent on any text", () => {
		fc.assert(
			fc.property(fc.string({ unit: "binary" }), (text) => fold(fold(text)) === fold(text)),
		);
	});

	it("agrees with lowercasing on ASCII", () => {
		const ascii = Array.from({ length: 128 }, (_, i) => String.fromCodePoint(i)).join("");
		expect(fold(ascii)).toBe(ascii.toLowerCase());
	});

	it("differs from lowercasing where Unicode says it should", () => {
		const cases: [string, string, string][] = [
			["Kelvin sign", "\u212A", "k"],
			["capital sharp s, to one code point", "\u1E9E", "\u00DF"],
			["final sigma", "\u03C2", "\u03C3"],
			["Cherokee folds to the capital", "\uAB70", "\u13A0"],
			["dotted capital I has no simple folding", "\u0130", "\u0130"],
		];
		expect(cases.filter(([, from, to]) => fold(from) !== to).map(([name]) => name)).toEqual([]);
		expect("\uAB70".toLowerCase()).toBe("\uAB70");
	});
});
