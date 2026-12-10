import type { ResultCell } from "../result/types";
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

/** The one form of decimal text, as Postgres prints `numeric`: no exponent, no bare point. */
export const DECIMAL_TEXT = /^-?\d+(?:\.\d+)?$/u;

/**
 * A plain decimal with its point moved `by` places to the right (to the left when negative):
 * "0.425" by 2 is "42.5". Only the point moves: every digit is kept, and no float is made.
 */
export function movePoint(digits: string, by: number): string {
	const [whole = "0", part = ""] = digits.replace("-", "").split(".");
	const all = `${whole}${part}`;
	const at = whole.length + by;
	const padded = at <= 0 ? `${"0".repeat(1 - at)}${all}` : all.padEnd(at, "0");
	const cut = Math.max(at, 1);
	const left = padded.slice(0, cut).replace(/^0+(?=\d)/u, "");
	const right = padded.slice(cut);
	const sign = digits.startsWith("-") && /[1-9]/u.test(all) ? "-" : "";
	return `${sign}${left}${right === "" ? "" : `.${right}`}`;
}

/** Decimal text with an exponent: digits, maybe a fraction, then the power ("1.5e-7", "2E+3"). */
const EXPONENT_TEXT = /^(?<digits>-?\d+(?:\.\d+)?)e(?<power>[+-]?\d+)$/iu;

/** The largest power of ten written out: past it a text is not taken for a number worth its zeros. */
const MOST_POWER = 400;

/**
 * Decimal text as a plain decimal: itself when it is one, and with its exponent written out
 * when it has one ("1e-7" is "0.0000001"). Undefined for a text that is no number. The one
 * place an exponent is written out.
 */
export function plainDecimalText(text: string): string | undefined {
	if (DECIMAL_TEXT.test(text)) return text;
	const found = EXPONENT_TEXT.exec(text)?.groups;
	const power = Number(found?.["power"]);
	if (found === undefined || Math.abs(power) > MOST_POWER) return undefined;
	return movePoint(found["digits"] ?? "0", power);
}

/**
 * A float as plain decimal text: the shortest digits that read back as it (JavaScript's own),
 * with an exponent written out, so 1e21 is "1000000000000000000000" and 1e-7 is "0.0000001".
 * The one place a float becomes decimal text. Undefined for NaN and the infinities.
 */
export const plainDecimal = (value: number): string | undefined =>
	Number.isFinite(value) ? plainDecimalText(String(value)) : undefined;

/** Decimal text as minor units. Undefined when it is not a number with at most `scale` places. */
export function parseExact(text: string, scale: number): Exact | undefined {
	if (!DECIMAL_TEXT.test(text)) return undefined;
	const [whole = "0", fraction = ""] = text.replace("-", "").split(".");
	// Places past the scale may hold nothing: 12.50 is a number of tenths, 12.55 is not.
	if (/[1-9]/u.test(fraction.slice(scale))) return undefined;
	const units = BigInt(`${whole}${fraction.slice(0, scale).padEnd(scale, "0")}`);
	return text.startsWith("-") ? -units : units;
}

/** How many places after the point a plain decimal has: "12.50" has two, "12" none. */
export const decimalPlaces = (digits: string): number => digits.split(".")[1]?.length ?? 0;

/**
 * A cell's number as plain decimal text: an exact cell's digits (an exponent written out), the
 * digits a float is written in, or a text that is a number's (a driver may hand a number over
 * as its text). Undefined for a cell that is not a finite number: a float that is not one, a
 * text that is no number, a mark, a yes or no, or nothing. The one reader of a cell's digits.
 */
export function cellDigits(cell: ResultCell | undefined): string | undefined {
	if (typeof cell === "number") return plainDecimal(cell);
	if (typeof cell === "string") return plainDecimalText(cell.trim());
	if (cell !== null && typeof cell === "object" && "v" in cell) return plainDecimalText(cell.v);
	return undefined;
}
