import type { DumbbellRow, Measure, Value } from "../src/index";
import { settled } from "./arbitraries";
import { movedOwed, placesOwed, wholeRows } from "./slope-reads";

// What a slope chart's summary owes, worked out from the rows given and never read back from the
// chart: the row that rose most up the order and the one that fell most, each of two rows or
// more and none among equals, how many kept their place, and how a place is said in English.

/** A place as English says it: 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st, 22nd. */
export function ordinal(place: number): string {
	const teens = place % 100 >= 11 && place % 100 <= 13;
	const ending = teens ? "th" : (["th", "st", "nd", "rd"][place % 10] ?? "th");
	return `${String(place)}${ending}`;
}

/** A row a summary names: its two values and its two places. */
export type Most = {
	label: string;
	from: number;
	to: number;
	places: { from: number; to: number };
};

/** The one of some rows that moved furthest; none for no rows, or when the two furthest moved alike. */
function furthest(movers: readonly (Most & { moved: number })[]): Most | undefined {
	const [first, second] = movers.toSorted((a, b) => Math.abs(b.moved) - Math.abs(a.moved));
	if (first === undefined) return undefined;
	return second !== undefined && Math.abs(second.moved) === Math.abs(first.moved)
		? undefined
		: first;
}

/**
 * What the summary owes of the rows' moves: of the rows with both values (Other aside), two or
 * more, the one that gained the most places and the one that lost the most, each only when no
 * other moved as far its way; and how many kept their place.
 */
export function riseOwed(
	rows: readonly DumbbellRow<Value>[],
	reads: Pick<Measure, "text" | "better">,
): { rose: Most | undefined; fell: Most | undefined; still: number } {
	const places = placesOwed(rows, reads);
	const movers = wholeRows(rows).flatMap((row) => {
		const at = places.get(row);
		const moved = at === undefined ? undefined : movedOwed(at);
		const [from, to] = [settled(row.from), settled(row.to)];
		if (at?.from === undefined || at.to === undefined || moved === undefined) return [];
		if (from === null || to === null) return [];
		return [{ label: row.label, from, to, places: { from: at.from, to: at.to }, moved }];
	});
	const several = movers.length >= 2;
	return {
		rose: several ? furthest(movers.filter((one) => one.moved > 0)) : undefined,
		fell: several ? furthest(movers.filter((one) => one.moved < 0)) : undefined,
		still: movers.filter((one) => one.moved === 0).length,
	};
}
