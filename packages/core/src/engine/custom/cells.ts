import { EngineError } from "../../error/refusal";
import { parseExact } from "../../exact/decimal";
import type { Primitive } from "../../types/primitives";
import type { HostCell } from "./request";

/** A host's answer that does not keep the contract: a bug in the host, not a refusal. */
function wrong(what: string, cell: HostCell | undefined): never {
	const shown = typeof cell === "bigint" ? cell.toString() : JSON.stringify(cell ?? null);
	throw new TypeError(`The custom source answered ${shown} where ${what} was expected.`);
}

const inner = (cell: HostCell | undefined) =>
	typeof cell === "object" && cell !== null ? cell.v : cell;

/** A count: a whole number as a number, digit text, a bigint or an `int` cell. */
export function intOf(cell: HostCell | undefined): bigint {
	const v = inner(cell);
	if (typeof v === "bigint") return v;
	if (typeof v === "number" && Number.isSafeInteger(v)) return BigInt(v);
	if (typeof v === "string" && /^-?\d+$/u.test(v)) return BigInt(v);
	return wrong("a whole number", cell);
}

/** An exact number as minor units at `scale`, or null; the text NaN is a stored NaN. */
export function exactOf(cell: HostCell | undefined, scale: number): bigint | null {
	const v = inner(cell);
	if (v === null || v === undefined) return null;
	if (v === "NaN")
		throw new EngineError(
			"NUMERIC_STORAGE",
			"A decimal column this query reads holds NaN, which is not an exact number.",
		);
	if (typeof v === "bigint") return v * 10n ** BigInt(scale);
	const text = typeof v === "number" && Number.isSafeInteger(v) ? String(v) : v;
	const minor = typeof text === "string" ? parseExact(text, scale) : undefined;
	return minor ?? wrong(`a decimal with at most ${scale} places`, cell);
}

/** A float, or null; a value that is not finite is no value. */
export function floatOf(cell: HostCell | undefined): number | null {
	if (cell === null || cell === undefined) return null;
	if (typeof cell === "number") return Number.isFinite(cell) ? cell : null;
	return wrong("a number", cell);
}

/** A dimension's value or a bucket's label: a plain value. */
export function plainOf(cell: HostCell | undefined): Primitive {
	if (cell === null || cell === undefined) return null;
	if (typeof cell === "bigint") return cell.toString();
	if (typeof cell === "object") return wrong("a plain value", cell);
	return cell;
}
