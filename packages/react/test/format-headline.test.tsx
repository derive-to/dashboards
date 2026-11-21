import { describe, expect, it } from "vitest";
import { formatCell } from "../src/format";
import { formatHeadline, headlineWriterOf } from "../src/headline";

// How a tile's large number is written, and how a number a driver sent as text is read: one
// case for each side of each line the rule draws.

const EN = { locale: "en-US" };

describe("a value a driver sent as its text", () => {
	const amount = { role: "measure" as const, type: "decimal" as const, unit: "USD" };
	it.each([
		["an amount, as any amount", "1487340.03", amount, "$1,487,340.03"],
		[
			"a count, with its groups",
			" 16685 ",
			{ role: "calc" as const, type: "int" as const },
			"16,685",
		],
		[
			"a group that is a number, as the name it is",
			"2024",
			{ role: "dimension" as const, type: "int" as const },
			"2024",
		],
		[
			"a text column's text, as it is",
			"1487340.03",
			{ role: "measure" as const, type: "string" as const },
			"1487340.03",
		],
		["what is no number, as it is", "n/a", amount, "n/a"],
		["a bare point, as it is", ".", amount, "."],
		["a fraction with no digit before its point", ".5", amount, "$0.50"],
		["a negative one, with a true minus", "-.5", amount, "−$0.50"],
		["a number with a plus before it", "+1234.5", amount, "$1,234.50"],
		["a number with a point after it", "5.", amount, "$5"],
	])("writes %s", (_what, cell, column, text) => {
		expect(formatCell(cell, column, EN)).toBe(text);
	});
});

describe("a headline", () => {
	const usd = { type: "decimal" as const, unit: "USD" };
	const decimal = (v: string) => ({ t: "decimal" as const, v });

	// A rate is the number a tile is read by, and is read against what it was: a tenth of a
	// point is kept from ten percent up, where a table's cell keeps whole percents.
	const points = { type: "float" as const, format: "percent" as const };
	const share = { ...points, fraction: true as const };
	it.each([
		["a rate in points to a tenth", 25.24, points, "25.2%"],
		["a rate held as a fraction to a tenth", 0.2524, share, "25.2%"],
		["an exact rate by its own digits", decimal("42.857143"), points, "42.9%"],
		["a whole rate without a zero after it", 25, points, "25%"],
		["all of it", 1, share, "100%"],
		["a rate under ten as everywhere", 8.24, points, "8.2%"],
		["a tiny rate by its first figures, as everywhere", 0.06, points, "0.06%"],
		["a fall with a true minus", -12.34, points, "−12.3%"],
		["a signed rate with its plus", 12.34, { ...points, signed: true as const }, "+12.3%"],
		["no rate at all", 0, points, "0%"],
		["a rate of a thousand percent or more whole, as everywhere", 4250.5, points, "4,251%"],
	])("writes %s", (_what, cell, column, text) => {
		expect(formatHeadline(cell, column, EN)).toBe(text);
	});

	it.each([
		["a large amount in whole units", decimal("1487340.03"), usd, "$1,487,340"],
		["rounded, not cut", decimal("1487340.50"), usd, "$1,487,341"],
		["from a thousand", decimal("1000.49"), usd, "$1,000"],
		["from the least amount two places write as a thousand", decimal("999.995"), usd, "$1,000"],
		[
			"an exact amount a float would round across that line",
			decimal("999.99999999999999999999"),
			usd,
			"$1,000",
		],
		[
			"a calc's amount, which says its format",
			decimal("1487340.03"),
			{ ...usd, format: "currency" as const },
			"$1,487,340",
		],
		[
			"a calc's plain number, which says its format",
			decimal("16685.25"),
			{ type: "decimal" as const, format: "number" as const },
			"16,685",
		],
		["a small amount with its cents", decimal("205.35"), usd, "$205.35"],
		["just under a thousand with its cents", decimal("999.99"), usd, "$999.99"],
		["the most that two places write under a thousand", decimal("999.994"), usd, "$999.99"],
		["a large plain number whole", decimal("16685.25"), { type: "decimal" as const }, "16,685"],
		["a float amount whole", 1487340.03, { type: "float" as const, unit: "USD" }, "$1,487,340"],
		[
			"an amount a driver sent as text",
			"1487340.03",
			{ ...usd, role: "measure" as const },
			"$1,487,340",
		],
		["a negative amount by its size", decimal("-2500.75"), usd, "−$2,501"],
		["a small negative amount with a true minus too", decimal("-205.35"), usd, "−$205.35"],
		[
			"an amount past a float's digits by its own",
			decimal("12345678901234567890.55"),
			usd,
			"$12,345,678,901,234,567,891",
		],
	])("writes %s", (_what, cell, column, text) => {
		expect(formatHeadline(cell, column, EN)).toBe(text);
	});

	it.each([
		[
			"where the locale puts it after the amount",
			"nl-NL",
			decimal("-2500.75"),
			usd,
			/^US\$\s−2\.501$/u,
		],
		[
			"as a locale that has one already writes it",
			"sv-SE",
			decimal("-2500.75"),
			usd,
			/^−2\s501\sUS\$$/u,
		],
	])("writes a negative's sign as a true minus %s", (_what, locale, cell, column, text) => {
		expect(formatHeadline(cell, column, { locale })).toMatch(text);
	});

	it("keeps the places of a currency written to three: a thousandth of it is not a cent's part", () => {
		const dinar = { type: "decimal" as const, unit: "KWD" };
		expect(formatHeadline(decimal("1234.567"), dinar, EN)).toBe("KWD\u00A01,234.567");
		expect(formatCell(decimal("1234.567"), dinar, EN)).toBe("KWD\u00A01,234.567");
		expect(formatCell(1234.567, { type: "float", unit: "KWD" }, EN)).toBe("KWD\u00A01,234.567");
		expect(formatCell(decimal("999.50"), { type: "decimal", unit: "JPY" }, EN)).toBe("¥999.50");
	});

	it.each([
		["a rise of money", decimal("1491463.97"), { ...usd, signed: true as const }, "+$1,491,464"],
		[
			"a rise of a plain number",
			2500.5,
			{ type: "float" as const, signed: true as const },
			"+2,501",
		],
		["a fall", decimal("-4500.10"), { ...usd, signed: true as const }, "−$4,500"],
		["a level that is no change", decimal("1200.00"), usd, "$1,200"],
	])("keeps the sign of a change in whole units: %s", (_what, cell, column, text) => {
		// Written whole, a rise of a thousand or more lost its plus while a fall kept its minus,
		// so a rise read as a level.
		expect(formatHeadline(cell, column, EN)).toBe(text);
	});

	it.each([
		["just under ten, as its cell", 9.96, "10.0%"],
		["ten and a little, to a tenth", 10.06, "10.1%"],
		["ten exactly", 10, "10%"],
	])("says no less than a cell does where a rate rounds to ten: %s", (_what, cell, text) => {
		expect(formatHeadline(cell, points, EN)).toBe(text);
	});

	it("writes a rate in full as its headline, which says more than a cell: a number tile in full does not say less", () => {
		const full = headlineWriterOf({ display: { full: true } });
		// In full, a rate read "25%" over "down 0.5 pts from 25%" again: both whole percents.
		expect(full(0.2462, share, EN)).toBe("24.6%");
		expect(full(0.2512, share, EN)).toBe("25.1%");
		// An amount in full has its cents.
		expect(full(decimal("1487340.03"), usd, EN)).toBe("$1,487,340.03");
	});

	it("leaves a text that starts with a hyphen as it is", () => {
		expect(formatHeadline("-north", { type: "string" }, EN)).toBe("-north");
	});

	it.each([
		["a percent", decimal("4250.5"), { type: "decimal" as const, format: "percent" as const }],
		[
			"a duration",
			{ t: "int" as const, v: "7200" },
			{ type: "decimal" as const, format: "duration" as const },
		],
		["a text", "1487340.03", { type: "string" as const }],
		["no value", null, usd],
		["a float that is not a number", Number.POSITIVE_INFINITY, { type: "float" as const }],
	])("writes %s as any cell is written", (_what, cell, column) => {
		expect(formatHeadline(cell, column, EN)).toBe(formatCell(cell, column, EN));
	});
});
