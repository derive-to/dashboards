import type { ResultCell } from "@derive-to/dashboards-core";

// Which cells keep every digit, and how two of them compare without a float between them. An
// amount past 2^53 that moved by one moved by one, and sorts one place from its neighbour.
// Core's `exact/` owns exact values on the server, where they are rounded and divided; a
// browser only compares two and moves a point, which whole numbers and text do with no decimal
// library to load.

const PLAIN_DECIMAL = /^-?\d+(\.\d+)?$/u;

/**
 * A cell's exact digits ("12.50"), when it has them: exact cells written as plain decimals, and
 * whole numbers a float holds exactly; undefined for any other float, whose digits are not exact.
 */
export const exactDigits = (cell: ResultCell | undefined): string | undefined => {
	if (typeof cell === "number") return Number.isSafeInteger(cell) ? String(cell) : undefined;
	if (cell !== null && typeof cell === "object" && "v" in cell && typeof cell.v === "string")
		return PLAIN_DECIMAL.test(cell.v) ? cell.v : undefined;
	return undefined;
};

/** A decimal as an integer of `scale` fraction digits: "12.5" at scale 2 is 1250n. */
export const unitsOf = (digits: string, scale: number) => {
	const negative = digits.startsWith("-");
	const [whole = "0", fraction = ""] = digits.replace("-", "").split(".");
	return BigInt(`${negative ? "-" : ""}${whole}${fraction.padEnd(scale, "0")}`);
};

/** How many places after the point a decimal text has. */
const placesOf = (digits: string) => digits.split(".")[1]?.length ?? 0;

/** Which of two exact decimals is the larger: below zero when the first is smaller, zero when they are equal. */
export function compareExact(a: string, b: string): number {
	const scale = Math.max(placesOf(a), placesOf(b));
	const d = unitsOf(a, scale) - unitsOf(b, scale);
	return d === 0n ? 0 : d > 0n ? 1 : -1;
}

/**
 * A plain decimal with its point moved `by` places to the right (to the left when negative):
 * "0.425" by 2 is "42.5". Only the point moves: every digit is kept, and no float is made.
 */
export function moved(digits: string, by: number): string {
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

const EXPONENT = /^(?<digits>-?\d+(?:\.\d+)?)e(?<power>[+-]?\d+)$/iu;

/** The largest power of ten written out: past it a text is not taken for a number worth its zeros. */
const MOST_POWER = 400;

/**
 * Decimal text as a plain decimal: itself when it is one, and with its exponent written out
 * when it has one ("1e-7" is "0.0000001"). Undefined for a text that is no number.
 */
export function plainText(text: string): string | undefined {
	if (PLAIN_DECIMAL.test(text)) return text;
	const found = EXPONENT.exec(text)?.groups;
	const power = Number(found?.["power"]);
	if (found === undefined || Math.abs(power) > MOST_POWER) return undefined;
	return moved(found["digits"] ?? "0", power);
}

/**
 * A finite number as plain decimal text: the digits JavaScript writes it in, with an exponent
 * written out, so it reads as a number wherever it is pasted.
 */
export const plainOf = (value: number): string => plainText(String(value)) ?? String(value);

/**
 * A number's cell as plain decimal text: an exact cell's digits (an exponent written out),
 * the digits a float is written in, or a text that is a number's. Undefined for a cell that is
 * not a finite number: a float that is not one, or a text that is no number.
 */
export function digitsOf(cell: ResultCell | undefined): string | undefined {
	if (typeof cell === "number") return Number.isFinite(cell) ? plainOf(cell) : undefined;
	// A driver may hand a number over as its text.
	if (typeof cell === "string") return plainText(cell.trim());
	if (cell !== null && typeof cell === "object" && "v" in cell && typeof cell.v === "string")
		return plainText(cell.v);
	return undefined;
}
