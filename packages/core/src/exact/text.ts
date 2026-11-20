import type { Exact } from "./decimal";

// Exact values as decimal text, and back. Whole numbers and text do both exactly, so a browser
// that only reads a cell or adds a few parts needs no decimal library; dividing and rounding,
// which do, are in `decimal.ts`. `test/exact-text.laws.test.ts` holds these to that library's
// own reading and writing of the same numbers.

/** Minor units as decimal text: 1234 at scale 2 is "12.34"; -5 at scale 2 is "-0.05". */
export function formatExact(value: Exact, scale: number): string {
	const digits = (value < 0n ? -value : value).toString().padStart(scale + 1, "0");
	const whole = digits.slice(0, digits.length - scale);
	const fraction = scale === 0 ? "" : `.${digits.slice(digits.length - scale)}`;
	return `${value < 0n ? "-" : ""}${whole}${fraction}`;
}

/** How JavaScript writes a number with an exponent: one digit, maybe a fraction, then the power. */
const EXPONENT_FORM = /^(?<sign>-?)(?<lead>\d)(?:\.(?<rest>\d+))?e(?<power>[+-]\d+)$/u;

/**
 * A float as plain decimal text: the shortest digits that read back as it (JavaScript's own),
 * with an exponent written out, so 1e21 is "1000000000000000000000" and 1e-7 is "0.0000001".
 * The one place a float becomes decimal text. Undefined for NaN and the infinities.
 */
export function plainDecimal(value: number): string | undefined {
	if (!Number.isFinite(value)) return undefined;
	const text = String(value);
	const found = EXPONENT_FORM.exec(text)?.groups;
	if (found === undefined) return text;
	const digits = `${found["lead"] ?? ""}${found["rest"] ?? ""}`;
	const point = 1 + Number(found["power"]);
	const plain =
		point >= digits.length
			? digits.padEnd(point, "0")
			: point <= 0
				? `0.${"0".repeat(-point)}${digits}`
				: `${digits.slice(0, point)}.${digits.slice(point)}`;
	return `${found["sign"] ?? ""}${plain}`;
}

/** The one form of decimal text, as Postgres prints `numeric`: no exponent, no bare point. */
const DECIMAL_TEXT = /^-?\d+(?:\.\d+)?$/u;

/** Decimal text as minor units. Undefined when it is not a number with at most `scale` places. */
export function parseExact(text: string, scale: number): Exact | undefined {
	if (!DECIMAL_TEXT.test(text)) return undefined;
	const [whole = "0", fraction = ""] = text.replace("-", "").split(".");
	// Places past the scale may hold nothing: 12.50 is a number of tenths, 12.55 is not.
	if (/[1-9]/u.test(fraction.slice(scale))) return undefined;
	const units = BigInt(`${whole}${fraction.slice(0, scale).padEnd(scale, "0")}`);
	return text.startsWith("-") ? -units : units;
}
