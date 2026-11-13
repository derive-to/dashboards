import { SIMPLE_FOLDING } from "./casefold-data";

function parsePair(pair: string): [number, number] {
	const [from = "", to = ""] = pair.split(":");
	return [Number.parseInt(from, 16), Number.parseInt(to, 16)];
}

/** Every code point the table changes, and what it folds to, in the table's order. */
const PAIRS: readonly (readonly [number, number])[] = Object.freeze(
	SIMPLE_FOLDING.split(" ")
		.filter((pair) => pair !== "")
		.map((pair) => parsePair(pair)),
);

/** Code point to its simple case folding. Code points not listed fold to themselves. */
const FOLDING: Readonly<Record<number, number>> = Object.freeze(Object.fromEntries(PAIRS));

/**
 * Unicode simple case folding (Unicode 16, statuses C and S): the fold every "ci" comparison
 * uses, in the oracle and, built from the same table, in every database. It maps one code
 * point to one code point, so lengths and positions never change.
 */
export function fold(text: string): string {
	return Array.from(text, (char) => {
		const point = char.codePointAt(0) ?? 0;
		return String.fromCodePoint(FOLDING[point] ?? point);
	}).join("");
}

/** Every code point the table changes, for the database functions built from it. */
export function foldingPairs(): readonly (readonly [number, number])[] {
	return PAIRS;
}

/**
 * The pairs of the table that fold onto a code point of `targets`, which is folded text. A
 * test that compares position by position against text made of `targets` (equals, contains,
 * starts with) answers the same on text folded by these pairs alone as on text folded whole,
 * so a database folds a column with a table a few pairs long, built from the literal side.
 */
export function foldingOnto(targets: string): readonly (readonly [number, number])[] {
	const wanted = new Set(Array.from(targets, (char) => char.codePointAt(0) ?? 0));
	return PAIRS.filter(([, to]) => wanted.has(to));
}
