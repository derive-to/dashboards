import { type NumberShape, type NumberValue, textOf, tickOf } from "./number";
import { formatsIn, placesIn, type Writable, writeStyled } from "./write";

// The one writer of numbers. The React kit and the charts write every number they show by
// this one (a cell, a headline, a tick, a label, a tooltip, a summary): one rounding rule
// (`digits.ts`), one sign (`write.ts`), so no two parts of a page write a value two ways.

export type { NumberShape } from "./number";
export { signOf } from "./number";
export { currencyOf, MINUS } from "./write";

/** How numbers are written in one locale. */
export type NumberWriter = {
	/** A number in full, by its column's shape: a percent, a duration, money or a plain number. */
	text: (value: NumberValue, shape?: NumberShape) => string;
	/** A short axis label (12K, $1.25M, 0.025): three figures, which hold every round step an axis takes. */
	tick: (value: number, shape?: NumberShape) => string;
	/** A number in a style of the caller's, with the sign rule (a headline's whole units). */
	styled: (style: Intl.NumberFormatOptions, value: Writable) => string;
	/** The places a currency's amounts are written to: two, or its own where that has more. */
	places: (currency: string | undefined) => number;
};

/** A writer for each locale, each made once and held by the caller: a table must not make one per cell. */
export function numberWriters(): (locale?: string) => NumberWriter {
	const made = new Map<string, NumberWriter>();
	return (locale) => {
		const found = made.get(locale ?? "");
		if (found !== undefined) return found;
		const formats = formatsIn(locale);
		// A currency's places are read from Intl once: a table asks them of every cell it writes.
		const places = new Map<string | undefined, number>();
		const placesOf = (currency: string | undefined) => {
			const known = places.get(currency) ?? placesIn(formats, currency);
			places.set(currency, known);
			return known;
		};
		const writer: NumberWriter = {
			text: (value, shape = {}) => textOf(value, shape, formats),
			tick: (value, shape = {}) => tickOf(value, shape, formats),
			styled: (style, value) => writeStyled(formats, style, value),
			places: placesOf,
		};
		made.set(locale ?? "", writer);
		return writer;
	};
}
