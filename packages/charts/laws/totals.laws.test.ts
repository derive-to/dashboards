import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Reading, readingOf } from "../src/data/digits";
import { measure, partsChart, stackChart, tableMeasure } from "../src/index";

/**
 * A total of some values, any of them given as decimal text (a driver's numeric), is added
 * exactly: each text by its own digits, each number by the shortest digits that read back as it
 * (what a reader is shown of it), so a host's number beside a driver's text adds up as both are
 * written, past what a float holds too. A total of numbers alone is a number. The sum is worked
 * out here apart from the code, in whole units of the finest place any value has.
 */

/** Decimal text as whole units of a power of ten: "12.5" is 125 at one place, "1e21" is 1e21 at none. */
function unitsOf(text: string): { units: bigint; scale: number } {
	const [mantissa = "0", power = "0"] = text.toLowerCase().split("e");
	const [whole = "0", fraction = ""] = mantissa.replace("-", "").split(".");
	const shift = Number(power);
	const scale = Math.max(0, fraction.length - shift);
	const units = BigInt(`${whole}${fraction}`) * 10n ** BigInt(Math.max(0, shift - fraction.length));
	return { units: mantissa.startsWith("-") ? -units : units, scale };
}

/** Some decimal texts added up, as whole units of the finest place any has. */
function added(texts: readonly string[]): { units: bigint; scale: number } {
	const each = texts.map((text) => unitsOf(text));
	const scale = Math.max(0, ...each.map((one) => one.scale));
	const units = each.reduce((sum, one) => sum + one.units * 10n ** BigInt(scale - one.scale), 0n);
	return { units, scale };
}

/** Whether two decimal texts are one number. */
function same(a: string, b: string): boolean {
	const x = unitsOf(a);
	const y = unitsOf(b);
	return x.units * 10n ** BigInt(y.scale) === y.units * 10n ** BigInt(x.scale);
}

/** A value as given: a number, of any size and places, or decimal text of up to thirty digits. */
const given = fc.oneof(
	fc.double({ min: -1e20, max: 1e20, noNaN: true, noDefaultInfinity: true }),
	fc.integer({ min: 0, max: 99_999 }).map((cents) => cents / 100),
	fc
		.tuple(fc.bigInt({ min: 0n, max: 10n ** 28n }), fc.integer({ min: 0, max: 4 }))
		.map(([units, places]) => {
			const digits = units.toString().padStart(places + 1, "0");
			return places === 0 ? digits : `${digits.slice(0, -places)}.${digits.slice(-places)}`;
		}),
);

/** A value as a chart reads it: its number, and its digits when it came as text. */
const readingFrom = (one: number | string): Reading =>
	typeof one === "string" ? { value: Number(one), digits: one } : { value: one };

/** How a reader writes a value they were shown: a text as it is, a number as its shortest digits. */
const shown = (one: number | string) => (typeof one === "string" ? one : String(one));

/** What is wrong with the digits a total of some values is written by: none when they are right. */
function wrongTotal(list: readonly (number | string)[]): string | undefined {
	const { digits } = readingOf(list.map((one) => readingFrom(one)));
	if (!list.some((one) => typeof one === "string"))
		return digits === undefined ? undefined : `numbers alone are written by digits ${digits}`;
	const sum = added(list.map((one) => shown(one)));
	const exact = `${String(sum.units)}e-${String(sum.scale)}`;
	if (digits === undefined) return `no digits, where the sum is ${exact}`;
	return same(digits, exact) ? undefined : `${digits}, where the sum is ${exact}`;
}

describe("a total of numbers and decimal text", () => {
	it("is their exact sum, each number by its shortest digits, when any came as text; a number when none did", () => {
		fc.assert(
			fc.property(fc.array(given, { minLength: 2, maxLength: 8 }), (list) => {
				expect(wrongTotal(list)).toBeUndefined();
			}),
		);
	});

	it("is written so by a parts chart and a stack, a host's number beside a driver's text", () => {
		const visits = measure("Visits", { currency: "USD" });
		const env = { width: 560, height: 240, measure: tableMeasure };
		const parts = [
			{ key: "a", label: "Annual", value: "12345678901234567.89" },
			{ key: "b", label: "Monthly", value: 0.12 },
		];
		const stack = {
			rows: [{ key: "r", label: "All" }],
			parts: parts.map(({ key, label }) => ({ key, label })),
			values: [parts.map((part) => part.value)],
		};
		const total = "$12,345,678,901,234,568.01";
		expect(partsChart(parts, { measure: visits }, env).summary).toContain(`Total: ${total}`);
		const row = stackChart(stack, { measure: visits }, env).hover?.stops[0];
		expect(row?.note).toBe(`Total ${total}`);
	});
});
