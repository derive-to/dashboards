import type { Drawn, Point } from "@derive-to/dashboards-react";

// A bar by category is keyed by what it is about, as the data names it: its raw x cell. A key
// is never a place in a list, so a category keeps its key when a filter drops a row before it,
// and a host that links charts through the stop, or the table's rows, finds the same category.

/**
 * A key for each of some things in turn, from its raw cell as JSON: a cell met again is told
 * apart by how many times it has come ("#2"), which no JSON text ends with.
 */
export function toldApart(): (raw: string) => string {
	const seen = new Map<string, number>();
	return (raw) => {
		const times = (seen.get(raw) ?? 0) + 1;
		seen.set(raw, times);
		return times === 1 ? raw : `${raw}#${String(times)}`;
	};
}

/**
 * Each point, its place and its key: its raw x cell as JSON, the form `toSeries` keys points
 * by, so two categories that read alike stay apart. A split's points are one per x cell
 * already; a plain answer's are one per row, and nothing in an answer says no two rows share
 * an x cell (with no key column, every row's reads as null), so a cell met again is told apart
 * (`toldApart`).
 */
export function keyedPoints(drawn: Drawn): { point: Point; i: number; key: string }[] {
	const keyOf = toldApart();
	return drawn.points.map((point, i) => ({ point, i, key: keyOf(JSON.stringify(drawn.xAt(i))) }));
}
