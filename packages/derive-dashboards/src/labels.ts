import {
	isMark,
	type Model,
	type ResultCell,
	type ResultColumn,
	shownAsMember,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { listingMeasure } from "./listing";

type Rows = readonly (readonly ResultCell[])[];

/** Runs one query under the request's own viewer, lock and policy, and returns its rows. */
export type RunRows = (query: WireQuery) => Promise<{ rows: Rows }>;

/** Each value's name from rows that hold the value at `key` and its name at `name`; the first wins. */
function namesIn(rows: Rows, key: number, name: number): Record<string, string> {
	const labels: Record<string, string> = {};
	for (const row of rows) {
		const [k, n] = [row[key], row[name]];
		if (typeof k === "string" && typeof n === "string" && !(k in labels)) labels[k] = n;
	}
	return labels;
}

/** The cells of one column across row sets, skipping marks. */
function cellsAt(index: number, sets: readonly (Rows | undefined)[]) {
	return sets.flatMap((rows) =>
		(rows ?? []).flatMap((row) => {
			const cell = row[index];
			return cell === undefined || isMark(cell) ? [] : [cell];
		}),
	);
}

/**
 * The names of some values of a dimension shown as another, read by one query grouped by the
 * value and its name under the same viewer and lock (the query's closure holds the names, so
 * whoever may not read them was refused before). Undefined for a dimension shown as itself.
 */
export async function namesOf(
	model: Model,
	at: { source: string; member: string; keys: readonly unknown[] },
	run: RunRows,
): Promise<Record<string, string> | undefined> {
	const shown = shownAsMember(model, at.source, at.member);
	if (shown === undefined) return undefined;
	const keys = [...new Set(at.keys.filter((v): v is string => typeof v === "string"))];
	if (keys.length === 0) return {};
	// No limit: the keys bound the rows, and a value with two names must not crowd one out.
	const read = await run({
		kind: "aggregate",
		source: at.source,
		measures: [{ id: "m1", measure: listingMeasure(model, at.member) }],
		dimensions: [
			{ id: "d1", member: at.member },
			{ id: "d2", member: shown },
		],
		filters: { member: at.member, op: "in", values: keys },
	});
	return namesIn(read.rows, 0, 1);
}

/**
 * The labels of an answer's dimension columns that are `shownAs` another: from the answer's own
 * rows when it groups by the names too, else by one query grouped by the value and its name,
 * under the same viewer and lock (the query's closure holds the names, so whoever may not read
 * them was refused before). A value with no name is left out, and shows as itself.
 */
export function labelColumns(
	model: Model,
	answer: {
		query: WireQuery;
		columns: readonly ResultColumn[];
		sets: readonly (Rows | undefined)[];
	},
	run: RunRows,
): Promise<ResultColumn[]> {
	const { query, columns, sets } = answer;
	return Promise.all(
		columns.map(async (column, i) => {
			if (column.role !== "dimension" || column.member === undefined) return column;
			const shown = shownAsMember(model, query.source, column.member);
			if (shown === undefined) return column;
			const named = columns.findIndex((c) => c.role === "dimension" && c.member === shown);
			if (named !== -1)
				return {
					...column,
					labels: namesIn(
						sets.flatMap((r) => r ?? []),
						i,
						named,
					),
				};
			const keys = cellsAt(i, sets);
			const at = { source: query.source, member: column.member, keys };
			return { ...column, labels: (await namesOf(model, at, run)) ?? {} };
		}),
	);
}
