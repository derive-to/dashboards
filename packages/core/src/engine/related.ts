import { EngineError } from "../error/refusal";
import { formatExact } from "../exact/text";
import { resolveMeasure } from "../model/member";
import type { WireQuery } from "../query/types";
import type { ReadSession } from "../types/source";
import { guardsFor, sourceDef } from "./access";
import { assertPlan } from "./assert";
import { joinConditions } from "./build";
import { readable } from "./context";
import { filterSql } from "./filter";
import { bound } from "./measure";
import { rowExact, storedLevel } from "./numbers";
import { postgres } from "./postgres";
import { factRows } from "./prepare";
import { statement } from "./read";
import { type Fragment, ident, join, keyword, sql } from "./sql";
import type { SqlBase } from "./sql-pass";
import { type SqlSelection, sqlSelection } from "./sql-reader";

type Related = SqlSelection & {
	columns?: readonly string[];
	measures: readonly { join: string; measure: string }[];
};

function exactMeasure(input: Related, source: string, measure: string) {
	const def = resolveMeasure(input.model, source, measure);
	if (!def) throw new EngineError("MEASURE_UNKNOWN", "The requested field is not a measure.");
	if ((def.kind !== "sum" && def.kind !== "min" && def.kind !== "max") || def.numeric === "float")
		throw new EngineError("QUERY_INVALID", "Choose an exact sum, minimum or maximum.");
	return { ...def, numeric: def.numeric };
}

function events(input: Related, root: SqlBase, name: string, column: (key: string) => string) {
	const parent = sourceDef(input.model, input.source);
	const edge = parent.joins?.[name];
	if (edge?.relationship !== "one_to_many" || sourceDef(input.model, edge.to).in !== parent.in)
		throw new EngineError("JOIN_UNKNOWN", "Choose a one-to-many relationship on this connection.");
	const measures = input.measures.flatMap((m, i) =>
		m.join === name ? [{ id: `m${i + 1}` as const, slot: i, measure: m.measure }] : [],
	);
	const query: WireQuery = { source: edge.to, kind: "aggregate", measures };
	const guards = guardsFor(
		{ model: input.model, locks: root.ctx.expectedLocks, required: root.ctx.expectedRequired },
		edge.to,
	);
	const plan = { fact: edge.to, refs: root.b.plan.refs, guards };
	if (!readable(plan, edge.to)) throw new EngineError("PLAN_ASSERTION", "Source unavailable.");
	const b = { ...root.b, plan };
	const { from, where, scope } = factRows(b, query);
	const on = edge.on.map(([key, fk]) => [column(key), fk] as const);
	const match = join(joinConditions(postgres, on, "a", scope.alias), sql` AND `);
	const group = join(parent.key.map((k) => ident("a", column(k))));
	const emit = (
		values: Fragment[],
		invalid: Fragment,
		filter: Fragment,
	) => sql`SELECT ${group}, ${join(values)}, ${invalid}
FROM ${from} JOIN population a ON ${match} WHERE NOT a.invalid AND (${filter})`;
	const empty = () => input.measures.map(() => sql`NULL::numeric`);
	const all = empty();
	const separate: Fragment[] = [];
	const totals: Fragment[] = [];
	for (const { id, slot, measure } of measures) {
		const def = exactMeasure(input, edge.to, measure);
		const filter = bound(def.where);
		const values = filter ? empty() : all;
		values[slot] = rowExact(b, scope, def);
		const alias = ident(id);
		totals.push(
			sql`${keyword(def.kind)}(${alias}) * ${formatExact(1n, def.numeric.scale)}::numeric AS ${alias}`,
		);
		if (filter)
			separate.push(emit(values, sql`0`, sql`${where} AND ${filterSql(b, scope, filter)}`));
	}
	assertPlan(plan, b.model, root.ctx, [...b.relations.keys()]);
	const bad = storedLevel(b, query, scope.alias);
	if (!bad) throw new EngineError("NUMERIC_STORAGE", "Missing exact storage check.");
	return { streams: [emit(all, bad, where), ...separate], totals };
}

/**
 * For a trusted Postgres host: project a population's keys (k1...), requested physical
 * columns (d1...) and exact related measures (m1...). Each child history groups separately.
 * No rows gives null. An unread amount flags the row, even outside a measure's own filter.
 * The host governs column access and must check unread and invalid (null or duplicate
 * key) over the complete population. Locks must apply to every participating source.
 */
export async function sqlRelated(input: Related, session: ReadSession): Promise<Fragment> {
	const source = sourceDef(input.model, input.source);
	if (input.measures.length === 0)
		throw new EngineError("QUERY_INVALID", "Choose related measures.");
	const { base, rows, unread } = await sqlSelection(input, session, postgres);
	if (unread.length > 0)
		throw new EngineError("RANGE_INVALID", "Incomplete selection. Some dates could not be read.");
	const names = [...new Set(input.measures.map((m) => m.join))];
	const fields = new Map<string, string>();
	const column = (key: string) => {
		const alias = fields.get(key) ?? `r${fields.size}`;
		fields.set(key, alias);
		return alias;
	};
	const columns = (keys: readonly string[], prefix: string) =>
		keys.map((k, i) => sql`${ident("p", column(k))} AS ${ident(prefix + String(i + 1))}`);
	const ids = input.measures.map((_, i) => ident(`m${i + 1}`));
	const projection = [...columns(source.key, "k"), ...columns(input.columns ?? [], "d"), ...ids];
	const children = names.map((name) => events(input, base, name, column));
	const streams = children.flatMap((child) => child.streams);
	const totals = children.flatMap((child) => child.totals);
	const partitions = join(source.key.map((k) => ident(column(k))));
	const keys = source.key.map((key) => ident("r", key));
	const invalid = sql`(${join(
		keys.map((key) => sql`${key} IS NULL`),
		sql` OR `,
	)} OR count(*) OVER (PARTITION BY ${join(keys)}) <> 1)`;
	const selected = [...fields].map(([key, id]) => sql`${ident("r", key)} AS ${ident(id)}`);
	return statement(
		base,
		sql`SELECT * FROM (
   WITH population AS (SELECT ${invalid} AS invalid, ${join(selected)} FROM (${rows}) r),
   events(${partitions},${join(ids)},bad) AS (${join(streams, sql` UNION ALL `)})
   SELECT ${join(projection)}, coalesce(unread,false) AS unread, p.invalid
   FROM population p LEFT JOIN (
     SELECT ${partitions}, ${join(totals)}, max(bad)>0 AS unread FROM events GROUP BY ${partitions}
   ) sums USING (${partitions})
 ) totals`,
	);
}
