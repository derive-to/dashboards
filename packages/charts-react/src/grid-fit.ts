import { ENGLISH, type GridData, type Measure, type Value } from "@derive-to/dashboards-charts";

// A heat grid over time has a column a bucket. With more buckets than the picture has pixels,
// its columns would lie over one another, and a year of days by a few rows is thousands of
// marks. So neighbouring buckets share a column, as columns over time do: each cell is the
// average of its buckets' values, the column is named by the buckets it holds, and the value
// says it is an average. A shared cell is no one row of the answer, so it opens nothing.

/** The least a bucket's column is drawn wide, in pixels: narrower, and neighbours share one. */
const LEAST = 3;

/** The average of the values there are; none of none. */
function meanOf(values: readonly Value[]): Value {
	const known = values.filter((value) => value !== null);
	return known.length === 0 ? null : known.reduce((sum, value) => sum + value, 0) / known.length;
}

/** A column for the buckets from one to another: named by both, and keyed as no bucket is. */
function shared(columns: GridData["columns"], from: number, size: number) {
	const first = columns[from];
	const last = columns[Math.min(from + size, columns.length) - 1];
	return {
		label: `${first?.label ?? ""} – ${last?.label ?? ""}`,
		key: `${first?.key ?? ""}…${last?.key ?? ""}`,
	};
}

/**
 * A grid over time and its measure as they are drawn in a picture of a width: as given where
 * every bucket has room for a column, else with neighbouring buckets sharing one.
 */
export function fitGrid(data: GridData, measure: Measure, width: number) {
	const room = Math.max(1, Math.floor(width / LEAST));
	const size = Math.ceil(data.columns.length / room);
	if (size <= 1) return { data, measure };
	const starts = data.columns.flatMap((_column, i) => (i % size === 0 ? [i] : []));
	const merged: GridData = {
		rows: data.rows,
		columns: starts.map((from) => shared(data.columns, from, size)),
		values: data.values.map((row) => starts.map((from) => meanOf(row.slice(from, from + size)))),
	};
	// Known gap: said in English, as a merged column's note is (README, Known gaps).
	return {
		data: merged,
		measure: { ...measure, label: `${measure.label} · ${ENGLISH.averaged(size)}` },
	};
}
