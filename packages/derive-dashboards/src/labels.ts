import {
	isMark,
	isSensitive,
	type Model,
	parseMemberId,
	type ResultCell,
	type ResultColumn,
	resolveDimension,
	type SourceDef,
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

/** The tenant column of each tenant key a source is tied to by its own columns. */
const tenantColumns = (model: Model, source: string): Record<string, string> => {
	const tenant = model.sources[source]?.tenant;
	return tenant !== undefined && "columns" in tenant ? tenant.columns : {};
};

type Pair = readonly [local: string, foreign: string];

/** A name one join away: the source joined, the join's pairs, the pair matching the id, the name. */
type IdJoin = { to: string; on: readonly Pair[]; id: Pair; name: string };

/** A string dimension's column, and the join and name it is shown as one join away. */
function shownThrough(model: Model, source: string, member: string) {
	const def = resolveDimension(model, source, member)?.dimension;
	if (def?.kind !== "string" || def.collation !== "binary") return;
	const shown = parseMemberId(shownAsMember(model, source, member) ?? "");
	if (shown?.join === undefined) return;
	return { column: def.column, join: shown.join, name: shown.name };
}

/** The join a dimension's name one join away is read through, and the pair that matches its id. */
function idJoin(model: Model, source: string, member: string): IdJoin | undefined {
	const shown = shownThrough(model, source, member);
	if (shown === undefined) return;
	const join = model.sources[source]?.joins?.[shown.join];
	const id = join?.on.find(([local]) => local === shown.column);
	if (join === undefined || id === undefined) return;
	return { to: join.to, on: join.on, id, name: shown.name };
}

/** Whether a pair matches a tenant column of one source to the same tenant's of the other. */
const sameTenant = (model: Model, source: string, to: string, [local, foreign]: Pair) => {
	const theirs = tenantColumns(model, to);
	return Object.entries(tenantColumns(model, source)).some(
		([k, c]) => c === local && theirs[k] === foreign,
	);
};

/** Only use the names table directly when its query can group by the unmodified key
 * with an ordinary row count. Otherwise the fact-side join already supplies the measure. */
function lookupFields(model: Model, source: string, target: SourceDef, foreign: string) {
	const key = Object.entries(target.dimensions).find(
		([name, d]) =>
			d.kind === "string" &&
			d.column === foreign &&
			d.collation === "binary" &&
			!isSensitive(model, source, name) &&
			d.shownAs === undefined,
	)?.[0];
	const count = Object.entries(target.measures).find(
		([name, m]) =>
			m.kind === "count" &&
			m.distinct === undefined &&
			m.where === undefined &&
			!isSensitive(model, source, name),
	)?.[0];
	return key === undefined || count === undefined ? undefined : { key, count };
}

/**
 * Where a name one join away can be read from its own table: the joined source's dimension on
 * the column the join matches the id to, and the name. Only when every other pair of the join
 * matches a tenant column to the same tenant's, which the tenant filter on the joined source
 * already holds. Reading the names through the rows that hold the ids reads every one of those
 * rows first: all of an account's sessions, for a few plans' names.
 */
function namesTable(model: Model, source: string, member: string) {
	const join = idJoin(model, source, member);
	if (join === undefined) return;
	const others = join.on.filter((pair) => pair !== join.id);
	if (!others.every((pair) => sameTenant(model, source, join.to, pair))) return;
	const target = model.sources[join.to];
	const fields = target && lookupFields(model, join.to, target, join.id[1]);
	if (fields === undefined) return;
	return {
		source: join.to,
		key: `${join.to}.${fields.key}`,
		name: `${join.to}.${join.name}`,
		measure: `${join.to}.${fields.count}`,
	};
}

/**
 * The names of some values of a dimension shown as another, read by one query grouped by the
 * value and its name under the same viewer and lock (the query's closure holds the names, so
 * whoever may not read them was refused before): from the names' own table when the join allows
 * (`namesTable`), else through the rows that hold the values. Undefined for a dimension shown as
 * itself.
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
	const table = namesTable(model, at.source, at.member);
	const [source, key, name] =
		table === undefined ? [at.source, at.member, shown] : [table.source, table.key, table.name];
	// No limit: the keys bound the rows, and a value with two names must not crowd one out.
	const read = await run({
		kind: "aggregate",
		source,
		measures: [{ id: "m1", measure: table?.measure ?? listingMeasure(model, key) }],
		dimensions: [
			{ id: "d1", member: key },
			{ id: "d2", member: name },
		],
		filters: { member: key, op: "in", values: keys },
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
