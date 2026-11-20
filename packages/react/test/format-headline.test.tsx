import { describe, expect, it } from "vitest";
import { formatCell } from "../src/format";
import { formatHeadline } from "../src/headline";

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

	it("signs every figure of a number tile the same way: in full, a change, a second figure", () => {
		expect(formatCell(decimal("-2500.75"), usd, EN)).toBe("−$2,500.75");
		const change = { type: "decimal" as const, format: "percent" as const, signed: true as const };
		expect(formatCell(decimal("-4.2"), change, EN)).toBe("−4.2%");
	});

	it("keeps the places of a currency written to three: a thousandth of it is not a cent's part", () => {
		const dinar = { type: "decimal" as const, unit: "KWD" };
		expect(formatHeadline(decimal("1234.567"), dinar, EN)).toBe("KWD\u00A01,234.567");
		expect(formatCell(decimal("1234.567"), dinar, EN)).toBe("KWD\u00A01,234.567");
		expect(formatCell(1234.567, { type: "float", unit: "KWD" }, EN)).toBe("KWD\u00A01,234.567");
		expect(formatCell(decimal("999.50"), { type: "decimal", unit: "JPY" }, EN)).toBe("¥999.50");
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
