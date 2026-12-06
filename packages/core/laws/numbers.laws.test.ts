import { describe, expect, it, vi } from "vitest";
import { plainDecimal } from "../src/exact/text";
import { textOf } from "../src/format/number";
import { type Formats, formatsIn } from "../src/format/write";
import { type NumberShape, numberWriters } from "../src/index";
import { type NumberLawWriter, numberLaws, readBack, readFraction, signLaw } from "./numbers";

// The one writer of numbers (`src/format/`), held to the laws every writer in the library is
// (`numbers.ts`): within a tenth, never zero, order kept, one minus. The React kit and the charts
// run the same laws over their own writers, which write through this one.

const en = numberWriters()("en-US");

const full = (name: string, shape: NumberShape, read = readBack): NumberLawWriter => ({
	name,
	write: (v) => en.text(v, shape),
	read,
});

const exact = (name: string, shape: NumberShape): NumberLawWriter => ({
	name,
	write: (v) => en.text({ v: plainDecimal(v) ?? String(v) }, shape),
	read: readBack,
});

const tick = (name: string, shape: NumberShape, read = readBack): NumberLawWriter => ({
	name,
	write: (v) => en.tick(v, shape),
	read,
});

describe("the one writer", () => {
	numberLaws([
		full("a plain number", {}),
		full("money", { unit: "USD" }),
		full("a dinar", { unit: "KWD" }),
		full("a yen", { unit: "JPY" }),
		exact("an exact amount", {}),
		exact("exact money", { unit: "USD" }),
		full("a percent in points", { format: "percent" }),
		full("a percent as a fraction", { format: "percent", fraction: true }, readFraction),
		tick("an axis tick", {}),
		tick("a money tick", { unit: "USD" }),
		tick("a percent tick", { format: "percent", fraction: true }, readFraction),
	]);

	signLaw((locale) => {
		const w = numberWriters()(locale);
		return [
			(v: number) => w.text(v),
			(v: number) => w.text(v, { unit: "USD" }),
			(v: number) => w.text({ v: plainDecimal(v) ?? String(v) }, { unit: "EUR" }),
			(v: number) => w.text(v, { format: "percent" }),
			(v: number) => w.text(v, { format: "duration" }),
			(v: number) => w.tick(v),
			(v: number) => w.tick(v, { unit: "USD" }),
		];
	});
});

describe("a tick of money", () => {
	const magnitudes = Array.from({ length: 25 }, (_, i) => 10 ** (i - 6));
	it("is written in its currency's short form at every size from a millionth to a quintillion, never by a power of ten", () => {
		for (const size of magnitudes)
			for (const v of [size, 1.5 * size, 5 * size, -size]) {
				const text = en.tick(v, { unit: "USD" });
				expect(text, `${v}`).not.toMatch(/E/u);
				expect(text, `${v}`).toContain("$");
				expect(Math.abs(readBack(text) - v), `${v} written ${text}`).toBeLessThanOrEqual(
					0.005 * Math.abs(v),
				);
			}
	});

	it("reads $15,000T for fifteen thousand trillion dollars, where a plain number reads 1.5E16", () => {
		expect(en.tick(1.5e16, { unit: "USD" })).toBe("$15,000T");
		expect(en.tick(5e15, { unit: "USD" })).toBe("$5000T");
		expect(en.tick(1.5e16)).toBe("1.5E16");
	});
});

describe("what the audits found", () => {
	it("writes $0.004, −$0.004, 0.0049 beside 0.0051, 0.04% and ¥0.4 by their own figures", () => {
		expect(en.text(0.004, { unit: "USD" })).toBe("$0.004");
		expect(en.text(-0.004, { unit: "USD" })).toBe("−$0.004");
		expect([0.0049, 0.0051].map((v) => en.text(v, { unit: "USD" }))).toEqual([
			"$0.0049",
			"$0.0051",
		]);
		expect(en.text(0.0004, { format: "percent", fraction: true })).toBe("0.04%");
		expect(en.text(0.4, { unit: "JPY" })).toBe("¥0.4");
	});

	it("writes zero below zero as zero, with no minus", () => {
		expect(en.text(-0, { format: "percent", fraction: true })).toBe("0%");
		expect(en.text(-0, { unit: "USD" })).toBe("$0");
	});

	it("drops a whole amount's cents, float or exact, and keeps them when it has some", () => {
		const usd = { unit: "USD" };
		expect([en.text(1200, usd), en.text({ v: "1200.00" }, usd)]).toEqual(["$1,200", "$1,200"]);
		expect([en.text(4.5, usd), en.text({ v: "4.50" }, usd)]).toEqual(["$4.50", "$4.50"]);
	});

	it("gives each locale one writer, made once", () => {
		const writerFor = numberWriters();
		expect(writerFor("de-DE")).toBe(writerFor("de-DE"));
		expect(writerFor("de-DE").text(1234.5)).toBe("1.234,5");
	});
});

// A currency's places are read from Intl once a writer, not once a value: reading a format's
// options costs as much as writing the number, and a chart writes a value a row. Read once or
// read every time, every value is written the same.

/** The currencies the laws write in: two places, three (a dinar), none (a yen), four (a unit of account). */
const CURRENCIES = ["USD", "KWD", "JPY", "CLF", "EUR"];

/** Amounts in each currency, and plain numbers. */
const SHAPES: readonly NumberShape[] = [...CURRENCIES.map((unit) => ({ unit })), {}];

/** Locales that write numbers their own ways: grouping, decimal marks, digits and where the sign goes. */
const LOCALES = ["en-US", "de-DE", "fr-CH", "ar-EG", "hi-IN", "ja-JP"];

/** Values from a seed: floats of many sizes, either sign, some near a rounding line. */
const VALUES = Array.from({ length: 120 }, (_v, i) => {
	const size = 10 ** ((i % 13) - 4);
	const sign = i % 3 === 0 ? -1 : 1;
	return sign * size * (1 + ((i * 7919) % 997) / 997);
});

/** A locale's formats that read a currency's places from Intl at every value, as every value once did. */
function readEveryTime(locale: string): Formats {
	const { of, units } = formatsIn(locale);
	const places = (currency: string | undefined) =>
		currency === undefined
			? 2
			: Math.max(
					2,
					of({ style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2,
				);
	return { of, places, units };
}

describe("a currency's places", () => {
	it("are read from Intl once a writer, however many amounts it writes", () => {
		const read = vi.spyOn(Intl.NumberFormat.prototype, "resolvedOptions");
		const writer = numberWriters()("en-US");
		for (const value of VALUES)
			for (const shape of SHAPES) {
				writer.text(value, shape);
				writer.text({ v: plainDecimal(value) ?? "0" }, shape);
			}
		const reads = read.mock.calls.length;
		read.mockRestore();
		expect(reads).toBeLessThanOrEqual(CURRENCIES.length);
	});

	it("read once write every value as read every time, in every locale", () => {
		for (const locale of LOCALES) {
			const once = formatsIn(locale);
			const every = readEveryTime(locale);
			const written = (formats: Formats) =>
				SHAPES.flatMap((shape) =>
					VALUES.flatMap((value) => [
						textOf(value, shape, formats),
						textOf({ v: plainDecimal(value) ?? "0" }, shape, formats),
					]),
				);
			expect(written(once)).toEqual(written(every));
		}
	});
});
