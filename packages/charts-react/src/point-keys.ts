import { type ResultCell, roleOf, type TileAnswer } from "@derive-to/dashboards-core";
import type { Drawn, Point } from "@derive-to/dashboards-react";

// A bar by category is keyed by what it is about, as the data names it: its raw x cell. A key
// is never a place in a list, so a category keeps its key when a filter drops a row before it,
// and a host that links charts through the stop, or the table's rows, finds the same category.

type Answer = Pick<TileAnswer, "columns" | "rows">;

/**
 * A point's raw x cell: the x column's cell in a row behind the point. The x column is the
 * answer's first that is not a value, and a point with none reads as null, as `toSeries` reads
 * them (`packages/react/src/series.ts`); that rule is copied here until that package gives each
 * point its raw x.
 */
function xCellOf(drawn: Drawn, point: number, answer: Answer): ResultCell {
	const x = answer.columns.findIndex((c) => roleOf(c) !== "measure" && roleOf(c) !== "calc");
	const row = drawn.series.map((s) => drawn.rowAt(point, s.key)).find((r) => r !== undefined);
	const cell = row === undefined ? undefined : answer.rows[row]?.[x];
	return cell === undefined ? null : cell;
}

/**
 * Each point, its place and its key: its raw x cell as JSON, the form `toSeries` keys points
 * by, so two categories that read alike stay apart. A split's points are one per x cell
 * already; a plain answer's are one per row, and nothing in an answer says no two rows share
 * an x cell (with no key column, every row's reads as null), so a cell met again is told apart
 * by how many times it has come ("#2"), which no JSON text ends with.
 */
export function keyedPoints(
	drawn: Drawn,
	answer: Answer,
): { point: Point; i: number; key: string }[] {
	const seen = new Map<string, number>();
	return drawn.points.map((point, i) => {
		const raw = JSON.stringify(xCellOf(drawn, i, answer));
		const times = (seen.get(raw) ?? 0) + 1;
		seen.set(raw, times);
		return { point, i, key: times === 1 ? raw : `${raw}#${String(times)}` };
	});
}
