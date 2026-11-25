import { PALETTE } from "../theme";

// Which parts of a whole fold into one Other, for want of a colour of their own. Each part takes
// a palette place in a fixed order, never cycled, so past the palette's six the smallest fold:
// the one rule a parts chart and a stack fold by (a parts chart folds parts too thin to point at
// on top of it).

/**
 * The parts to fold into Other, given largest first: those past the palette's colours, and any
 * the chart folds for its own reason (`also`). A fold of one part alone into an Other of its own
 * would only rename it, so the next smallest goes with it; with no next one to take (two parts
 * or fewer), nothing folds. A host's own Other (`others`) takes a lone part, and is not renamed.
 */
export function foldedOf<T>(
	bySize: readonly T[],
	at: { others: number; also?: readonly T[] },
): Set<T> {
	const past = new Set([...bySize.slice(PALETTE), ...(at.also ?? [])]);
	if (past.size !== 1 || at.others > 0) return past;
	const next = bySize.findLast((one) => !past.has(one));
	if (next !== undefined && bySize.length > 2) past.add(next);
	else past.clear();
	return past;
}

/**
 * The parts past the palette's colours, given largest first, with nothing else taken: the parts
 * a chart of a measure that does not add up leaves out, since a sum of rates is no Other.
 */
export const pastPalette = <T>(bySize: readonly T[]): Set<T> => new Set(bySize.slice(PALETTE));
