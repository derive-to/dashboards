import { SIMPLE_FOLDING } from "./casefold-data";

function parsePair(pair: string): [number, number] {
	const [from = "", to = ""] = pair.split(":");
	return [Number.parseInt(from, 16), Number.parseInt(to, 16)];
}

/** Code point to its simple case folding. Code points not listed fold to themselves. */
const FOLDING: ReadonlyMap<number, number> = new Map(
	SIMPLE_FOLDING.split(" ")
		.filter((pair) => pair !== "")
		.map((pair) => parsePair(pair)),
);

/**
 * Unicode simple case folding (Unicode 16, statuses C and S): the fold every "ci" comparison
 * uses, in the oracle and, built from the same table, in every database. It maps one code
 * point to one code point, so lengths and positions never change.
 */
export function fold(text: string): string {
	return Array.from(text, (char) => {
		const point = char.codePointAt(0) ?? 0;
		return String.fromCodePoint(FOLDING.get(point) ?? point);
	}).join("");
}

/** Every code point the table changes, for the database functions built from it. */
export function foldingPairs(): readonly (readonly [number, number])[] {
	return [...FOLDING.entries()];
}
