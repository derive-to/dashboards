import type { ResultCell, ResultColumn, TileAnswer, TileResult } from "@derive-to/dashboards-core";
import { isValue } from "./columns";

// A widget that draws other queries beside its main one (`display.compareQueries`): one answer
// of them all, joined on their groups, so every renderer draws it as it draws any other.

/** The answer a joined line came from: its query, its own column's id, and each row's place in it. */
export type SeriesOrigin = {
	/** Absent for the tile's own query. */
	query?: string;
	answer: TileAnswer;
	entry: string;
	positions: ReadonlyMap<readonly ResultCell[], number>;
};

/** A joined answer, with where each of its lines came from, for a drill of the query it is of. */
export type Joined = TileAnswer & { seriesOrigins?: ReadonlyMap<string, SeriesOrigin> };

type Join = {
	columns: ResultColumn[];
	groups: Map<string, ResultCell[]>;
	origins: Map<string, SeriesOrigin>;
};

/** Adds one query's lines to the join, each row on the row of its groups. */
function join({ columns, groups, origins }: Join, answer: TileAnswer, query?: string) {
	const positions = new Map<readonly ResultCell[], number>();
	const keys = answer.columns.flatMap((column, i) => (isValue(column) ? [] : [i]));
	const lines = answer.columns.flatMap((column, from) => {
		if (!isValue(column)) return [];
		const id = query === undefined ? column.id : `${query}_${column.id}`;
		origins.set(id, {
			...(query === undefined ? {} : { query }),
			answer,
			entry: column.id,
			positions,
		});
		return [{ from, to: columns.push({ ...column, id }) - 1 }];
	});
	for (const [index, cells] of answer.rows.entries()) {
		const group = keys.map((i) => cells[i] ?? null);
		const key = JSON.stringify(group);
		const row = groups.get(key) ?? group;
		groups.set(key, row);
		positions.set(row, index);
		for (const { from, to } of lines) row[to] = cells[from] ?? null;
	}
}

/** A tile's answer with the lines of the queries drawn beside it; as it is where it has none. */
export function joined(main: TileResult | undefined): Joined | TileResult | undefined {
	if (main === undefined || "error" in main || (main.comparisonSeries ?? []).length === 0)
		return main;
	const made: Join = {
		columns: main.columns.filter((column) => !isValue(column)),
		groups: new Map(),
		origins: new Map(),
	};
	join(made, main);
	for (const { query, answer } of main.comparisonSeries ?? []) join(made, answer, query);
	// A group one of the queries has no row of has no value of it.
	const rows = [...made.groups.values()];
	for (const row of rows) for (const i of made.columns.keys()) row[i] ??= null;
	return { ...main, columns: made.columns, rows, seriesOrigins: made.origins };
}
