import { type NumberShape, numberWriters } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import {
	LAW_VALUES,
	type NumberLawWriter,
	numberLaws,
	readBack,
	readFraction,
	signLaw,
} from "../../core/laws/numbers";
import { type MeasureStyle, measure, percentText } from "../src/data/format";
import { barChart, renderSvg, tableMeasure } from "../src/index";

// The charts write every number (a label, a tick, a tooltip, an end label, a summary) by their
// measure's `text` and `tick`, and a share by `percentText`. Both are core's one writer, held
// here to the laws every writer in the library is held to (`core/laws/numbers.ts`), and shown
// to write what core writes, so a chart and a React tile never write one value two ways.

const STYLES: [string, MeasureStyle][] = [
	["a plain number", {}],
	["money", { currency: "USD" }],
	["a dinar", { currency: "KWD" }],
	["a yen", { currency: "JPY" }],
	["a percent", { percent: true }],
];

const writers = (style: MeasureStyle): NumberLawWriter[] => {
	const m = measure("M", { ...style, locale: "en-US" });
	const read = style.percent === true ? readFraction : readBack;
	return [
		{ name: "text", write: m.text, read },
		{ name: "tick", write: m.tick, read },
	];
};

describe.each(STYLES)("a measure of %s", (_name, style) => {
	numberLaws(writers(style));
});

describe("a share", () => {
	numberLaws([{ name: "percentText", write: percentText("en-US"), read: readFraction }]);
});

describe("one sign", () => {
	signLaw((locale) =>
		STYLES.flatMap(([, style]) => {
			const m = measure("M", { ...style, locale });
			return [m.text, m.tick];
		}),
	);
});

describe("one writer", () => {
	const shapeOf = (style: MeasureStyle): NumberShape =>
		style.percent === true
			? { format: "percent" as const, fraction: true }
			: style.currency === undefined
				? {}
				: { unit: style.currency };

	it.each(STYLES)("writes %s as core's writer does, in full and as a tick", (_name, style) => {
		const m = measure("M", { ...style, locale: "de-DE" });
		const core = numberWriters()("de-DE");
		for (const v of LAW_VALUES) {
			expect(m.text(v)).toBe(core.text(v, shapeOf(style)));
			expect(m.tick(v)).toBe(core.tick(v, shapeOf(style)));
		}
	});
});

describe("what the audit found", () => {
	const usd = measure("Amount", { currency: "USD" });

	it("writes $0.004, −$0.004, 0.0049 beside 0.0051, 0.04% and ¥0.4 by their own figures", () => {
		expect([usd.text(0.004), usd.tick(0.004), usd.text(-0.004)]).toEqual([
			"$0.004",
			"$0.004",
			"−$0.004",
		]);
		expect([usd.text(0.0049), usd.text(0.0051)]).toEqual(["$0.0049", "$0.0051"]);
		const share = measure("Rate", { percent: true });
		expect([share.text(0.0004), share.tick(0.0004)]).toEqual(["0.04%", "0.04%"]);
		expect(measure("Yen", { currency: "JPY" }).text(0.4)).toBe("¥0.4");
	});

	it("writes a money tick in its short form at any size, never by a power of ten", () => {
		expect([usd.tick(5e15), usd.tick(1.5e16)]).toEqual(["$5000T", "$15,000T"]);
	});

	it.each([
		[160, 100],
		[240, 120],
		[320, 160],
		[480, 180],
	])("labels a bar of $0.004 as not zero at %d by %d", (width, height) => {
		const rows = [
			{ label: "Big", value: 1487340.03 },
			{ label: "Tiny", value: 0.004 },
			{ label: "Neg", value: -205.35 },
		];
		const svg = renderSvg(
			barChart(rows, { measure: usd }, { width, height, measure: tableMeasure }),
		);
		const texts = [...svg.matchAll(/<text[^>]*>([^<]*)</gu)].map((m) => m[1] ?? "");
		expect(texts.filter((t) => /^[−-]?\$0(?:\.0+)?$/u.test(t))).toEqual([]);
		expect(texts).toContain("$0.004");
	});
});
