import {
	isMark,
	type Model,
	parseMemberId,
	type ResultCell,
	type ResultColumn,
	resolveDimension,
	shownAsMember,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { isDrillField } from "@derive-to/dashboards-core/internal";
import { rowCount } from "./listing";

type Rows = readonly (readonly ResultCell[])[];

/**
 * How names are read for one request: `run` runs one query under the request's own viewer, lock
 * and policy and returns its rows; `mayRead` says whether that viewer may read a member on its
 * own (neither rule keeps them from it).
 */
export type NamesRead = {
	run: (query: WireQuery) => Promise<{ rows: Rows }>;
	mayRead: (member: string) => Promise<boolean>;
};

/** Each value's name from rows that hold the value at `key` and its name at `name`; the first wins. */
function namesIn(rows: Rows, key: number, name: number): Record<string, string> {
	const labels: Record<string, string> = {};
	for (const row of rows) {
		const [k, n] = [row[key], row[name]];
		// A value that is a number names a label by its text, as `/meta/values` keys are written.
		const at = typeof k === "string" || typeof k === "number" ? String(k) : undefined;
		if (at !== undefined && typeof n === "string" && !(at in labels)) labels[at] = n;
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

/**
 * The names table's field on the column the join matches the id to: one the model declares, of
 * text compared as stored and shown as itself, so its values are the ids. None when the model
 * declares none: the names are then read through the rows that hold the ids.
 */
function idField(model: Model, to: string, foreign: string): string | undefined {
	const found = Object.entries(model.sources[to]?.dimensions ?? {}).find(
		([name, d]) =>
			!isDrillField(name) &&
			d.kind === "string" &&
			d.column === foreign &&
			d.collation === "binary" &&
			d.shownAs === undefined,
	);
	return found === undefined ? undefined : `${to}.${found[0]}`;
}

/**
 * Where a name one join away can be read from its own table: the joined source's field on the
 * column the join matches the id to, and the name. Only when every other pair of the join
 * matches a tenant column to the same tenant's, which the tenant filter on the joined source
 * already holds. Reading the names through the rows that hold the ids reads every one of those
 * rows first: all of an account's sessions, for a few plans' names.
 */
function namesTable(model: Model, source: string, member: string) {
	const join = idJoin(model, source, member);
	if (join === undefined) return;
	const others = join.on.filter((pair) => pair !== join.id);
	if (!others.every((pair) => sameTenant(model, source, join.to, pair))) return;
	const key = idField(model, join.to, join.id[1]);
	if (key === undefined) return;
	return { source: join.to, key, name: `${join.to}.${join.name}` };
}

/**
 * The names of some values of a dimension shown as another, read by one query grouped by the
 * value and its name under the same viewer and lock: from the names' own table when the join
 * allows and the reader may read its id field (`namesTable`), else through the rows that hold
 * the values. Undefined for a dimension shown as itself.
 *
 * Showing a field by another's name needs of its reader the name's field and its source, which
 * the query's closure holds (whoever may not read them was refused before), and nothing more:
 * the lookup's groups are counted by the library's own row count (`rowCount`, in the model a
 * drill reads, which `model` is), and a reader kept from the names table's id field is not
 * refused the names; they are read for them through the rows that hold the ids, which the
 * answer's own query already reads.
 */
export async function namesOf(
	model: Model,
	at: { source: string; member: string; keys: readonly unknown[] },
	read: NamesRead,
): Promise<Record<string, string> | undefined> {
	const shown = shownAsMember(model, at.source, at.member);
	if (shown === undefined) return undefined;
	const keys = [...new Set(at.keys.filter((v): v is string => typeof v === "string"))];
	if (keys.length === 0) return {};
	const found = namesTable(model, at.source, at.member);
	const table = found !== undefined && (await read.mayRead(found.key)) ? found : undefined;
	const [source, key, name] =
		table === undefined ? [at.source, at.member, shown] : [table.source, table.key, table.name];
	// No limit: the keys bound the rows, and a value with two names must not crowd one out.
	const answer = await read.run({
		kind: "aggregate",
		source,
		measures: [{ id: "m1", measure: rowCount(source) }],
		dimensions: [
			{ id: "d1", member: key },
			{ id: "d2", member: name },
		],
		filters: { member: key, op: "in", values: keys },
	});
	return namesIn(answer.rows, 0, 1);
}

/**
 * The labels of an answer's dimension columns that are `shownAs` another: from the answer's own
 * rows when it groups by the names too, else by one query grouped by the value and its name,
 * under the same viewer and lock (`namesOf`). A value with no name is left out, and shows as
 * itself.
 */
export function labelColumns(
	model: Model,
	answer: {
		query: WireQuery;
		columns: readonly ResultColumn[];
		sets: readonly (Rows | undefined)[];
	},
	read: NamesRead,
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
			return { ...column, labels: (await namesOf(model, at, read)) ?? {} };
		}),
	);
}
