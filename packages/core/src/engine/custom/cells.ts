import { EngineError } from "../../error/refusal";
import { parseExact } from "../../exact/decimal";
import type { Cell } from "../../query/types";
import { cellOf, exactNum } from "../../result/number";
import type { Primitive } from "../../types/primitives";
import { wholeNumber } from "../../value/stored";
import { nanRefusal } from "../nan";
import type { HostCell } from "./request";

/** A host's answer that does not keep the contract: a bug in the host, not a refusal. */
function wrong(what: string, cell: HostCell | undefined): never {
	// A bigint, NaN or an infinity as itself: JSON writes the last three as null.
	const plain = typeof cell === "bigint" || typeof cell === "number";
	const shown = plain ? String(cell) : JSON.stringify(cell ?? null);
	throw new EngineError(
		"ANSWER_INVALID",
		`The custom source answered ${shown} where ${what} was expected.`,
	);
}

/** Runs a decode, naming where a malformed answer was met (`where: ...`) in what it throws. */
function naming<T>(where: string, decode: () => T): T {
	try {
		return decode();
	} catch (error) {
		if (!(error instanceof EngineError) || error.code !== "ANSWER_INVALID") throw error;
		throw new EngineError("ANSWER_INVALID", `${where}: ${error.message}`);
	}
}

/** Decodes one column of a host's answer, naming the column (a member id) a malformed cell came in. */
export const inColumn = <T>(column: string, decode: () => T): T =>
	naming(`Column "${column}"`, decode);

/**
 * Decodes a host's answer, naming the source a malformed cell came from: which read of which
 * source the host answered wrongly is what its author needs to find the bug.
 */
export const decodedFrom = <T>(source: string, what: string, decode: () => T): T =>
	naming(`In its answer to a ${what} of "${source}"`, decode);

/**
 * A cell's value: a typed cell's text (`{ t: "int" | "decimal", v }`), or the cell itself, so
 * any other object or list is refused.
 */
function inner(cell: HostCell | undefined): unknown {
	if (typeof cell !== "object" || cell === null) return cell;
	const { t, v }: { t: unknown; v: unknown } = cell;
	return (t === "int" || t === "decimal") && typeof v === "string" ? v : cell;
}

/** A count: a whole number as a number, digit text, a bigint or an `int` cell. */
export const intOf = (cell: HostCell | undefined): bigint =>
	wholeNumber(inner(cell)) ?? wrong("a whole number", cell);

/** An exact number as minor units at `scale`, or null; the text NaN is a stored NaN. */
export function exactOf(cell: HostCell | undefined, scale: number): bigint | null {
	const v = inner(cell);
	if (v === null || v === undefined) return null;
	if (v === "NaN") throw nanRefusal();
	const whole = wholeNumber(v);
	if (whole !== undefined) return whole * 10n ** BigInt(scale);
	const minor = typeof v === "string" ? parseExact(v, scale) : undefined;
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

/**
 * A measure's cell over the rows a set of groups leaves out: its aggregate cells over every
 * row (`whole`) less the same cells of each kept group. Only for aggregates that add up over
 * disjoint sets of rows exactly: a count, and an exact sum beside its count of values.
 */
export type Less = (whole: readonly HostCell[], kept: readonly (readonly HostCell[])[]) => Cell;

/** `whole`'s cell `i` less each kept group's, read by `of`. */
function rest(
	of: (cell: HostCell | undefined) => bigint,
	whole: readonly HostCell[],
	kept: readonly (readonly HostCell[])[],
	i: number,
): bigint {
	return kept.reduce<bigint>((left, group) => left - of(group[i]), of(whole[i]));
}

/** A count of rows: the rows left out are counted by difference. */
export const countLess: Less = (whole, kept) => ({
	t: "int",
	v: rest(intOf, whole, kept, 0).toString(),
});

/**
 * An exact sum read beside its count of values: the values left out sum to the
 * difference, and there are none when their count is zero, so the sum is no value, as it is
 * over rows whose values are all null.
 */
export const sumLess =
	(scale: number): Less =>
	(whole, kept) => {
		if (rest(intOf, whole, kept, 1) === 0n) return null;
		return cellOf(
			exactNum(
				rest((c) => exactOf(c, scale) ?? 0n, whole, kept, 0),
				scale,
			),
			false,
		);
	};

/** A value a level kept from the host's answer (`Decoded.raw`): a cell, as it answered it. */
function isHostCell(value: unknown): value is HostCell {
	if (value === null) return true;
	const kind = typeof value;
	if (kind === "string" || kind === "number" || kind === "boolean" || kind === "bigint")
		return true;
	return typeof value === "object" && "t" in value && "v" in value;
}

/** The host cells a level kept, from `start` for `width`; a value that is not one is none. */
export const keptCells = (raw: readonly unknown[], start: number, width: number): HostCell[] =>
	raw.slice(start, start + width).map((v) => (isHostCell(v) ? v : null));
