import { type NumberShape, numberWriters } from "@derive-to/dashboards-core";
import * as fc from "fast-check";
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

/** The least share written as a number: a hundredth of a percent. */
const LEAST = 1e-4;

/** The locales a share too small to write is tried in. */
const LOCALES = ["en-US", "de-DE", "fr-FR", "ar-EG", "ja-JP"];

describe("a share", () => {
	// A share under the least step is written as under it, so it is not read back as a number:
	// the laws of nearness hold for sizes far enough above it that a neighbour is not under it.
	numberLaws(
		[{ name: "percentText", write: percentText({ locale: "en-US" }), read: readFraction }],
		LAW_VALUES.filter((v) => Math.abs(v) >= LEAST * 1.2),
	);

	it("above zero and under a hundredth of a percent is written as under that, never in E notation and never as none", () => {
		fc.assert(
			fc.property(
				fc.double({ min: Number.MIN_VALUE, max: LEAST, maxExcluded: true, noNaN: true }),
				fc.constantFrom(...LOCALES),
				(share, locale) => {
					const write = percentText({ locale });
					expect(write(share)).toBe(`<${write(LEAST)}`);
				},
			),
			{
				examples: [
					[1 / 100_000_001, "en-US"],
					[Number.MIN_VALUE, "en-US"],
				],
			},
		);
		expect(percentText({ locale: "en-US" })(1e-8)).toBe("<0.01%");
	});

	it("from a hundredth of a percent up is written as any percent is, unless that reads as the whole, never in E notation", () => {
		const plain = (locale: string) => measure("", { percent: true, locale }).text;
		fc.assert(
			fc.property(
				fc
					.tuple(fc.double({ min: LEAST, max: 1, noNaN: true }), fc.constantFrom(...LOCALES))
					.filter(([share, locale]) => share === 1 || plain(locale)(share) !== plain(locale)(1)),
				([share, locale]) => {
					const written = percentText({ locale })(share);
					expect(written).toBe(plain(locale)(share));
					expect(written).not.toMatch(/E/u);
				},
			),
		);
	});

	it("strictly between none and the whole is never written as either: 99.6% of the whole, not 100%", () => {
		fc.assert(
			fc.property(
				fc.oneof(
					fc.double({ min: 0, max: 1, minExcluded: true, maxExcluded: true, noNaN: true }),
					fc.double({ min: 1 - 0.01, max: 1, maxExcluded: true, noNaN: true }),
					fc.double({ min: 0, max: 0.01, minExcluded: true, noNaN: true }),
				),
				fc.constantFrom(...LOCALES),
				(share, locale) => {
					const write = percentText({ locale });
					expect([write(0), write(1)]).not.toContain(write(share));
				},
			),
			{
				examples: [
					[0.996, "en-US"],
					[0.9996, "en-US"],
					[0.9999, "en-US"],
					[1 - Number.EPSILON, "en-US"],
				],
			},
		);
		const write = percentText({ locale: "en-US" });
		expect([write(0.996), write(0.9996), write(0.9999), write(0.99995)]).toEqual([
			"99.6%",
			"99.96%",
			"99.99%",
			">99.99%",
		]);
	});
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

	it.each(
		["en-US", "de-DE"].flatMap((locale) =>
			STYLES.map(([name, style]) => [name, locale, style] as const),
		),
	)("writes %s in %s as core's writer does, in full and as a tick", (_name, locale, style) => {
		const m = measure("M", { ...style, locale });
		const core = numberWriters()(locale);
		for (const v of LAW_VALUES) {
			expect(m.text(v)).toBe(core.text(v, shapeOf(style)));
			expect(m.tick(v)).toBe(core.tick(v, shapeOf(style)));
		}
	});
});
