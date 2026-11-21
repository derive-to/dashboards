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
