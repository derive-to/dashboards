// How a number becomes text once its digits are chosen: by Intl, in the reader's locale, with
// the one sign rule. Every number the library writes goes through `writeStyled`.

/** The minus sign every number is written with: the true one (U+2212), as wide as a plus, not a hyphen. */
export const MINUS = "−";

/** A number as Intl takes it: a float, or decimal text that Intl formats exactly (ES2023 NumberFormat v3). */
export type Writable = number | `${number}`;

/**
 * How numbers are written in one locale, each part worked out once by whoever holds it: Intl's
 * number format for a style, and the places a currency's amounts are written to.
 */
export type Formats = {
	/** Intl's number format for a style. */
	of: (style: Intl.NumberFormatOptions) => Intl.NumberFormat;
	/**
	 * The places a number with a fraction is written to: two, or its currency's own where that
	 * has more, as a dinar has three. A thousandth of a dinar is not rounded away as a cent's part.
	 */
	places: (currency: string | undefined) => number;
	/** Parts of one amount, largest first, joined as the locale joins units ("7m 51s", "7分51秒"). */
	units: (parts: readonly string[]) => string;
};

/** Every number's sign rule, and a tie rounded half away from zero, as exact values are (`exact/decimal.ts`). */
const EVERY_FORMAT = { signDisplay: "negative", roundingMode: "halfExpand" } as const;

/**
 * Number formats in one locale, each made once: making one costs fifty times a format, and a
 * table or a chart would make one for every cell. A currency's places are read from Intl once
 * too: reading a format's options costs as much as writing a number, and every amount asks them.
 * The caches are the caller's, never the module's.
 */
export function formatsIn(locale: string | undefined): Formats {
	const made = new Map<string, Intl.NumberFormat>();
	const of = (style: Intl.NumberFormatOptions) => {
		const key = JSON.stringify(style);
		const format = made.get(key) ?? new Intl.NumberFormat(locale, { ...EVERY_FORMAT, ...style });
		made.set(key, format);
		return format;
	};
	const read = new Map<string | undefined, number>();
	const places = (currency: string | undefined) => {
		const known = read.get(currency) ?? placesOf(of, currency);
		read.set(currency, known);
		return known;
	};
	const list = new Intl.ListFormat(locale, { type: "unit", style: "narrow" });
	return { of, places, units: (parts) => list.format(parts) };
}

/** A currency's places as Intl writes its amounts, two at the least: read from the format's options. */
const placesOf = (of: Formats["of"], currency: string | undefined): number =>
	currency === undefined
		? 2
		: Math.max(2, of({ style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2);

/** Whether a part of a written number is its sign, wherever the locale writes it, or its exponent's. */
const isSign = (type: string) => type === "minusSign" || type === "exponentMinusSign";

/**
 * A number in a style, with the sign rule: a negative is written with a true minus, in the place
 * and with the marks the locale writes its own sign. Only a negative pays for reading the parts.
 */
export function writeStyled(
	formats: Formats,
	style: Intl.NumberFormatOptions,
	value: Writable,
): string {
	const format = formats.of(style);
	const written = format.format(value);
	if (!written.includes("-")) return written;
	// Intl types `formatToParts` as taking a number or bigint; it reads decimal text as `format` does.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	const parts = format.formatToParts(value as number);
	return parts.map((p) => (isSign(p.type) ? p.value.replace("-", MINUS) : p.value)).join("");
}

/** The ISO 4217 codes the runtime knows. Three capitals alone (RPM, SKU) are no currency. */
const CURRENCIES: readonly string[] = Object.freeze(Intl.supportedValuesOf("currency"));

/** A unit that is an ISO 4217 currency code ("USD"); undefined for any other unit. */
export function currencyOf(unit: string | undefined): string | undefined {
	return unit !== undefined && CURRENCIES.includes(unit) ? unit : undefined;
}

/** The style of an amount of a currency, which drops its cents when it has none ($1,200, $4.50). */
export const moneyOf = (currency: string | undefined): Intl.NumberFormatOptions =>
	currency === undefined
		? {}
		: { style: "currency", currency, trailingZeroDisplay: "stripIfInteger" };
