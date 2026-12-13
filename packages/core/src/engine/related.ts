import { EngineError } from "../error/refusal";
import { formatExact } from "../exact/text";
import { resolveMeasure } from "../model/member";
import { readColumns } from "../model/storage";
import type { BoundFilter } from "../query/filter";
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

function series(input: Related, choice: Related["measures"][number], slot: number) {
	const parent = sourceDef(input.model, input.source);
	const edge = parent.joins?.[choice.join];
	if (edge?.relationship !== "one_to_many" || sourceDef(input.model, edge.to).in !== parent.in)
		throw new EngineError("JOIN_UNKNOWN", "Choose a one-to-many relationship on this connection.");
	const def = resolveMeasure(input.model, edge.to, choice.measure);
	if (!def) throw new EngineError("MEASURE_UNKNOWN", "The requested field is not a measure.");
	if ((def.kind !== "sum" && def.kind !== "min" && def.kind !== "max") || def.numeric === "float")
		throw new EngineError("QUERY_INVALID", "Choose an exact sum, minimum or maximum.");
	const id = `m${slot + 1}` as const;
	const total = sql`${keyword(def.kind)}(${ident(id)}) * ${formatExact(1n, def.numeric.scale)}::numeric AS ${ident(id)}`;
	return { ...choice, id, slot, edge, total, def: { ...def, numeric: def.numeric } };
}

/** A correlated EXISTS in CASE can scan the whole related table per row. WHERE admits a semi-join. */
function correlated(f: BoundFilter): boolean {
	if ("all" in f) return f.all.some(correlated);
	if ("any" in f) return f.any.some(correlated);
	if ("not" in f) return correlated(f.not);
	return "some" in f || "none" in f;
}

type Series = ReturnType<typeof series>;

function events(root: SqlBase, keys: Fragment, all: Series[], role: Series) {
	const { edge } = role;
	const measures = all.filter((m) => m.join === role.join);
	const query: WireQuery = { source: edge.to, kind: "aggregate", measures };
	const guards = guardsFor(
		{ model: root.b.model, locks: root.ctx.expectedLocks, required: root.ctx.expectedRequired },
		edge.to,
	);
	const plan = { fact: edge.to, refs: root.b.plan.refs, guards };
	if (!readable(plan, edge.to)) throw new EngineError("PLAN_ASSERTION", "Source unavailable.");
	const b = { ...root.b, plan };
	const { from, where, scope } = factRows(b, query);
	const match = join(joinConditions(postgres, edge.on, "a", scope.alias), sql` AND `);
	const emit = (
		values: Fragment[],
		level: Fragment,
		filter: Fragment,
	) => sql`SELECT ${keys}, ${join(values)}, ${level}
 FROM ${from} JOIN population a ON ${match} WHERE ${filter}`;
	const common = all.map(() => sql`NULL::numeric`);
	const separate: Fragment[] = [];
	for (const { def, slot } of measures) {
		const value = rowExact(b, scope, def);
		const filter = bound(def.where);
		if (filter === undefined) {
			common[slot] = value;
			continue;
		}

		const test = filterSql(b, scope, filter);
		if (correlated(filter)) {
			const values = all.map((m) => (m.slot === slot ? value : sql`NULL::numeric`));
			separate.push(emit(values, sql`0`, sql`${where} AND (${test})`));
		} else common[slot] = sql`CASE WHEN ${test} THEN ${value} END`;
	}
	assertPlan(plan, b.model, root.ctx, [...b.relations.keys()]);
	const bad = storedLevel(b, query, scope.alias);
	if (!bad) throw new EngineError("NUMERIC_STORAGE", "Missing exact storage check.");
	return [emit(common, bad, where), ...separate];
}

/**
 * For a trusted Postgres host: project a population's keys (k1...), groupable physical
 * columns (d1...) and exact related measures (m1...). Independent histories add rows,
 * never multiply one another. Each parent supplies a single row even without events.
 * The host governs column access and must check unread amounts and invalid keys (null or
 * duplicate) over the complete population. Locks must apply to every participating source.
 */
export async function sqlRelated(input: Related, session: ReadSession): Promise<Fragment> {
	const source = sourceDef(input.model, input.source);
	if (input.measures.length === 0)
		throw new EngineError("QUERY_INVALID", "Choose related measures.");
	const seriesList = input.measures.map((m, i) => series(input, m, i));
	for (const name of new Set(seriesList.map((m) => m.edge.to))) {
		readColumns(input.model, {
			source: name,
			kind: "aggregate",
			measures: seriesList.filter((m) => m.edge.to === name),
		});
	}
	const { base, rows, unread } = await sqlSelection(input, session, postgres);
	if (unread.length > 0)
		throw new EngineError("RANGE_INVALID", "Incomplete selection. Some dates could not be read.");
	const extra = input.columns ?? [];
	const keys = source.key.map((_, i) => ident(`k${i + 1}`));
	const by = join([...keys, ...extra.map((_, i) => ident(`d${i + 1}`))]);
	const fields = [...source.key, ...extra];
	const selection = join(fields.map((name) => ident("a", name)));
	const roles = new Map(seriesList.map((m) => [m.join, m]));
	const edges = [...roles.values()];
	const links = edges.flatMap((m) => m.edge.on.map(([key]) => key));
	const inputs = join([...new Set([...fields, ...links])].map((k) => ident("r", k)));
	const streams = edges.flatMap((role) => events(base, selection, seriesList, role));
	const totals = join(seriesList.map((m) => m.total));
	const invalid = join(
		keys.map((k) => sql`${k} IS NULL`),
		sql` OR `,
	);
	const ids = join(seriesList.map((m) => ident(m.id)));
	const empty = join(seriesList.map(() => sql`NULL::numeric`));
	return statement(
		base,
		sql`SELECT * FROM (
   WITH population AS (SELECT ${inputs} FROM (${rows}) r),
   events(${by},${ids},bad) AS (
    SELECT ${selection},${empty},NULL::int FROM population a
    UNION ALL ${join(streams, sql` UNION ALL `)}
   )
   SELECT ${by},${totals},coalesce(max(bad)>0,false) AS unread,
    (${invalid} OR sum(count(*) FILTER(WHERE bad IS NULL)) OVER (PARTITION BY ${join(keys)})<>1) AS invalid
   FROM events GROUP BY ${by}
 ) totals`,
	);
}
