import type { Measure } from "./types";

// Measures for data that comes with no semantic layer: a chart drawn on its own. Inside
// Derive Dashboards a measure is made from the answer's column instead, which already says its
// unit, whether it is a rate, and how the product formats it.

export type MeasureStyle = {
	/** An ISO 4217 code: the values are money. */
	currency?: string;
	/** The values are fractions of one, read as percents. */
	percent?: boolean;
	whole?: boolean;
	additive?: boolean;
	better?: "up" | "down";
	locale?: string;
};

/** A measure whose values are plain numbers, money or percents, formatted by the locale's rules. */
export function measure(label: string, style: MeasureStyle = {}): Measure {
	const kind: Intl.NumberFormatOptions =
		style.currency === undefined
			? style.percent === true
				? { style: "percent" }
				: {}
			: { style: "currency", currency: style.currency };
	const compact = new Intl.NumberFormat(style.locale, {
		...kind,
		...(style.percent === true ? {} : { notation: "compact" as const }),
		// Stated outright: some runtimes give money two decimals in the short form unless told.
		minimumFractionDigits: 0,
		maximumFractionDigits: 1,
	});
	const whole = new Intl.NumberFormat(style.locale, {
		...kind,
		minimumFractionDigits: 0,
		maximumFractionDigits: 0,
	});
	// Whole percents read cleanly (67%); below 10% one decimal keeps small rates apart (4.5%).
	const short = (value: number) =>
		style.percent === true && Math.abs(value) >= 0.1 ? whole.format(value) : compact.format(value);
	const full = new Intl.NumberFormat(style.locale, {
		...kind,
		minimumFractionDigits: 0,
		maximumFractionDigits: style.percent === true ? 1 : style.currency === undefined ? 2 : 0,
	});
	return {
		label,
		tick: short,
		text: (value) => full.format(value),
		...(style.whole === undefined ? {} : { whole: style.whole }),
		// A percent is a rate: it is never summed.
		additive: style.additive ?? style.percent !== true,
		...(style.better === undefined ? {} : { better: style.better }),
	};
}
