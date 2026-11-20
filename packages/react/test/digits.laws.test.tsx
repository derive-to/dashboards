import type { ResultCell, ResultColumn } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { MOST_MOVED } from "../src/digits";
import { formatCell, formatTick } from "../src/format";
import { formatHeadline } from "../src/headline";
import { plainOf } from "../src/renderers/exact";
import { below, floatOf, seeded } from "./generate";

// Laws of how the kit writes a number (`numbers.ts`, by `digits.ts`), over generated values of
// every size and every way a column is written: a plain number, money, an exact amount, a
// percent in points or as a fraction, an axis tick, a headline.
//
// 1. Rounding never moves a number that is not zero by more than `MOST_MOVED` (a tenth) of itself,
//    and never writes it as zero.
// 2. A larger number never reads as the smaller one, and two numbers never read further apart,
//    by their ratio, than rounding each by a tenth can make them: 0.0051 is not "0.01" beside
//    0.0049's "0.0049".
// 3. One sign: every negative, in every locale, is written with a true minus (U+2212), never a
//    hyphen.

const EN = { locale: "en-US" };
const CASES = 1500;

type Writer = { name: string; write: (value: number) => string; read: (text: string) => number };

/** A number back from how it is written in en-US: a true minus, groups, a unit or a currency, a short scale. */
function readBack(text: string): number {
	const scales: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };
	const bare = text
		.replaceAll("−", "-")
		.replace(/\b[A-Z]{3}\b/u, "")
		.replaceAll(/[$,%+\s ]/gu, "");
	const scale = scales[bare.at(-1) ?? ""];
	return scale === undefined ? Number(bare) : Number(bare.slice(0, -1)) * scale;
}

const column = (shape: Partial<ResultColumn>): ResultColumn => ({
	id: "m",
	label: "M",
	role: "measure",
	type: "float",
	...shape,
});

const cellWriter = (
	name: string,
	shape: Partial<ResultColumn>,
	cell = (v: number): ResultCell => v,
): Writer => ({
	name,
	write: (v) => formatCell(cell(v), column(shape), EN),
	read: readBack,
});

const decimal = (v: number): ResultCell => ({ t: "decimal", v: plainOf(v) });

const WRITERS: Writer[] = [
	cellWriter("a plain number", {}),
	cellWriter("money", { unit: "USD" }),
	cellWriter("a dinar", { unit: "KWD" }),
	cellWriter("an exact amount", { type: "decimal" }, decimal),
	cellWriter("exact money", { type: "decimal", unit: "USD" }, decimal),
	cellWriter("a number sent as text", {}, (v) => plainOf(v)),
	cellWriter("a percent in points", { format: "percent" }),
	{
		...cellWriter("a percent as a fraction", { format: "percent", fraction: true }),
		read: (text) => readBack(text) / 100,
	},
	{ name: "an axis tick", write: (v) => formatTick(v, column({}), "en-US"), read: readBack },
	{
		name: "a money tick",
		write: (v) => formatTick(v, column({ unit: "USD" }), "en-US"),
		read: readBack,
	},
	{
		name: "a headline",
		write: (v) => formatHeadline({ t: "decimal", v: plainOf(v) }, column({ unit: "USD" }), EN),
		read: readBack,
	},
];

/** Pairs of neighbours, the larger first: each value and one within a few percent of it, either side of any rounding line near it. */
function neighbours(of: readonly number[]): [number, number][] {
	const random = seeded(11);
	return of.map((value) => {
		const one = Math.abs(value);
		const other = Number(
			(one * (1 + (random() - 0.5) * 0.1 * (1 + below(random, 3)))).toPrecision(6),
		);
		return one >= other ? [one, other] : [other, one];
	});
}

const values = (() => {
	const random = seeded(7);
	return Array.from({ length: CASES }, () => floatOf(random));
})();

describe.each(WRITERS)("$name", ({ write, read }) => {
	it("is never moved by rounding by more than a tenth of itself, nor written as zero", () => {
		for (const v of values) {
			const written = read(write(v));
			expect(Math.abs(written - v), `${v} written ${write(v)}`).toBeLessThanOrEqual(
				MOST_MOVED * Math.abs(v) * (1 + 1e-9),
			);
		}
	});

	it("keeps order, and never writes two numbers further apart than they are by more than rounding allows", () => {
		const most = (1 + MOST_MOVED) / (1 - MOST_MOVED);
		for (const [a, b] of neighbours(values)) {
			const [x, y] = [read(write(a)), read(write(b))];
			expect(x, `${a} ${write(a)} vs ${b} ${write(b)}`).toBeGreaterThanOrEqual(y);
			expect(x / y, `${a} ${write(a)} vs ${b} ${write(b)}`).toBeLessThanOrEqual((a / b) * most);
		}
	});
});

describe("what the audit found", () => {
	it("writes 0.0049 and 0.0051 to the same figures, as numbers and as money", () => {
		const float = column({});
		expect([0.0049, 0.0051, 0.006].map((v) => formatCell(v, float, EN))).toEqual([
			"0.0049",
			"0.0051",
			"0.006",
		]);
		const usd = column({ type: "decimal", unit: "USD" });
		expect(["0.0049", "0.0051"].map((v) => formatCell({ t: "decimal", v }, usd, EN))).toEqual([
			"$0.0049",
			"$0.0051",
		]);
	});

	it("writes a heatmap's cells as its axis does: 0.003, 0.006, 0.009, 0.012", () => {
		const rate = column({});
		const cells = [0.003, 0.006, 0.009, 0.012];
		expect(cells.map((v) => formatCell(v, rate, EN))).toEqual(
			cells.map((v) => formatTick(v, rate, "en-US")),
		);
	});
});

describe("one sign", () => {
	const LOCALES = ["en-US", "de-DE", "fr-FR", "sv-SE", "ar-EG", "hi-IN", "ja-JP", "he-IL"];
	const SHAPES: Partial<ResultColumn>[] = [
		{},
		{ unit: "USD" },
		{ type: "decimal", unit: "EUR" },
		{ format: "percent" },
		{ format: "percent", signed: true },
		{ format: "duration" },
	];
	const negatives = [-0.0049, -1.5, -205.35, -1487340.03, -5e-9, -1e21];

	it.each(LOCALES)("writes every negative with a true minus in %s, never a hyphen", (locale) => {
		for (const shape of SHAPES)
			for (const v of negatives) {
				const texts = [
					formatCell(v, column(shape), { locale }),
					formatCell({ t: "decimal", v: plainOf(v) }, column(shape), { locale }),
					formatTick(v, column(shape), locale),
					formatHeadline({ t: "decimal", v: plainOf(v) }, column(shape), { locale }),
				];
				for (const text of texts) {
					expect(text, `${v} ${JSON.stringify(shape)} in ${locale}`).not.toContain("-");
					expect(text, `${v} ${JSON.stringify(shape)} in ${locale}`).toContain("−");
				}
			}
	});
});
