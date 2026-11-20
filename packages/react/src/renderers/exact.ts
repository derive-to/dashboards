import { formatExact, parseExact, type ResultCell } from "@derive-to/dashboards-core";

// Which cells keep every digit, and how two of them compare and differ without a float between
// them. An amount past 2^53 that moved by one moved by one, and sorts one place from its
// neighbour. How exact values are read and written is core's (`exact/text.ts`, which brings no
// decimal library): this only lines two of them up at one scale.

/** How many places after the point a decimal text has. */
const placesOf = (digits: string) => digits.split(".")[1]?.length ?? 0;

/** Whether a text is a plain decimal, the one form core reads (no exponent, no bare point). */
const isDecimal = (text: string) => parseExact(text, placesOf(text)) !== undefined;

/**
 * A cell's exact digits ("12.50"), when it has them: exact cells written as plain decimals, and
 * whole numbers a float holds exactly; undefined for any other float, whose digits are not exact.
 */
export const exactDigits = (cell: ResultCell | undefined): string | undefined => {
	if (typeof cell === "number") return Number.isSafeInteger(cell) ? String(cell) : undefined;
	if (cell !== null && typeof cell === "object" && "v" in cell && typeof cell.v === "string")
		return isDecimal(cell.v) ? cell.v : undefined;
	return undefined;
};

/** a − b of two plain decimals in minor units at the longer scale of the two, by core. */
function minus(a: string, b: string) {
	const scale = Math.max(placesOf(a), placesOf(b));
	const units = (text: string) => parseExact(text, scale) ?? 0n;
	return { d: units(a) - units(b), scale };
}

const signOf = (d: bigint) => (d === 0n ? 0 : d > 0n ? 1 : -1);

/** Which of two exact decimals is the larger: below zero when the first is smaller, zero when they are equal. */
export const compareExact = (a: string, b: string): number => signOf(minus(a, b).d);

/** A change: which way it went, and its size as a cell to format. */
export type Difference = { sign: number; size: ResultCell };

/** a − b of two plain decimals, exactly, as a cell of `type`. */
export function exactDifference(a: string, b: string, type: "int" | "decimal"): Difference {
	const { d, scale } = minus(a, b);
	return { sign: signOf(d), size: { t: type, v: formatExact(d < 0n ? -d : d, scale) } };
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
	if (isDecimal(text)) return text;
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
