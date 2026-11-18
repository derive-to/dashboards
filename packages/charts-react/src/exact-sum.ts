import type { ResultCell } from "@derive-to/dashboards-core";
import { exactDigits } from "@derive-to/dashboards-react";

// A summed split's bar is written as the exact sum of its parts' cells, so an amount too long
// for a float keeps every digit, as each cell does. Core's `exact/` owns exact values on the
// server, where its decimal library rounds and divides them. A browser only adds a few parts,
// which whole numbers and text do exactly, so a chart tile brings no decimal library to the
// page; `exact-sum.laws.test.tsx` holds this sum to core's, digit for digit. Which cells have
// exact digits is the number tile's rule (`exactDigits`).

/** How many places after the point a decimal text has. */
const placesOf = (text: string) => text.split(".")[1]?.length ?? 0;

/** A plain decimal as a whole number of units of `scale` places: "12.5" at 2 is 1250n. */
function unitsOf(text: string, scale: number): bigint {
	const [whole = "0", fraction = ""] = text.replace("-", "").split(".");
	const units = BigInt(`${whole}${fraction.padEnd(scale, "0")}`);
	return text.startsWith("-") ? -units : units;
}

/** Whole units of `scale` places as a plain decimal: 1250n at 2 is "12.50", -5n at 2 is "-0.05". */
function textOf(units: bigint, scale: number): string {
	const digits = (units < 0n ? -units : units).toString().padStart(scale + 1, "0");
	const whole = digits.slice(0, digits.length - scale);
	const fraction = digits.slice(digits.length - scale);
	return `${units < 0n ? "-" : ""}${whole}${scale === 0 ? "" : `.${fraction}`}`;
}

/**
 * The exact sum of some cells, as a decimal cell at the longest scale among them; undefined when
 * there are none, or one has no exact digits (a float that is not whole).
 */
export function exactSum(cells: readonly ResultCell[]): ResultCell | undefined {
	const texts = cells.flatMap((cell) => exactDigits(cell) ?? []);
	if (texts.length === 0 || texts.length !== cells.length) return undefined;
	const scale = Math.max(...texts.map((text) => placesOf(text)));
	const sum = texts.reduce((total, text) => total + unitsOf(text, scale), 0n);
	return { t: "decimal", v: textOf(sum, scale) };
}
