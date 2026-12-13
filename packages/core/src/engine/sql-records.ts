import type { Primitive } from "../types/primitives";
import type { Dialect } from "./dialect";
import { instantSql, memberSql } from "./members";
import { prepare } from "./prepare";
import { read } from "./read";
import type { RecordRows, RecordsAsk } from "./reader";
import { decode, recordLayout } from "./record-layout";
import { primitive } from "./shape";
import { type Fragment, ident, join, keyword, sql } from "./sql";
import type { SqlBase, SqlPass } from "./sql-pass";

/** One place in the records order: what the rows are ordered by, and which way, nulls last. */
type Sort = {
	by: Fragment;
	dir: "asc" | "desc";
	column?: Fragment;
	literal?: (v: Fragment) => Fragment;
};

function keySort(dialect: Dialect, column: Fragment, dir: Sort["dir"]): Sort {
	const key = dialect.physicalKey;
	return key
		? { by: key(column), column, literal: (v) => key(column, v), dir }
		: { by: column, dir };
}

function cursorValue(sort: Sort, value: Primitive | undefined): Fragment | null {
	if (value === null || value === undefined) return null;
	const param = sql`${value}`;
	return sort.literal?.(param) ?? param;
}

const DIR = { asc: keyword("ASC NULLS LAST"), desc: keyword("DESC NULLS LAST") } as const;
const BEFORE = { asc: keyword(">"), desc: keyword("<") } as const;
const FROM = { asc: keyword(">="), desc: keyword("<=") } as const;

/**
 * The rows after `at` in the order of `sorts`, from the `i`th on: past it in the first sort
 * that differs, nulls last, all ties going to the next. A null place has only nulls after it.
 */
function after(sorts: readonly Sort[], at: readonly Primitive[], i: number): Fragment {
	const sort = sorts[i];
	if (sort === undefined) return sql`FALSE`;
	const value = cursorValue(sort, at[i]);
	const rest = after(sorts, at, i + 1);
	if (value === null) return sql`(${sort.by} IS NULL AND ${rest})`;
	return sql`(${sort.by} ${BEFORE[sort.dir]} ${value} OR ${sort.by} IS NULL OR (${sort.by} = ${value} AND ${rest}))`;
}

/**
 * The tests a page after `at` reads, in order, each a range an index on the order (then the
 * key) answers: past a value of the first sort, the rows from it (its ties tested on the next
 * sorts), then the rows where it is null; past a null, those nulls after it.
 */
function pagesAfter(sorts: readonly Sort[], at: readonly Primitive[]): Fragment[] {
	const [first] = sorts;
	if (first === undefined) return [];
	const value = cursorValue(first, at[0]);
	const rest = after(sorts, at, 1);
	if (value === null) return [sql`${first.by} IS NULL AND ${rest}`];
	const ties = sql`(${first.by} ${BEFORE[first.dir]} ${value} OR (${first.by} = ${value} AND ${rest}))`;
	return [sql`${first.by} ${FROM[first.dir]} ${value} AND ${ties}`, sql`${first.by} IS NULL`];
}

/** The columns' values and the order's: what each statement of a page selects. */
function pageSql(base: SqlBase, ask: RecordsAsk) {
	const { query } = ask;
	// The columns asked for are the shaped query's dimensions, which a caller may have chosen.
	const names = (query.dimensions ?? []).map((d) => d.member.slice(query.source.length + 1));
	const { def, columns } = recordLayout(base.input.model, query.source, { columns: names });
	const pass: SqlPass = { ...base, query, span: ask.span, p: prepare(base.b, query, ask.span) };
	const { b, p } = pass;
	const value = (id: string, dim: (typeof columns)[number]["dim"]): Fragment => {
		if (dim.kind === "time") return instantSql(b, "f", dim);
		const member = memberSql(b, p.scope, id);
		return member.stored ?? member.sql;
	};
	// An instant or a date orders as its column does, so an index on the column serves the
	// order; other storage (text, epoch numbers, wall-clock time) orders by its instant.
	const ordered = (id: string, dim: (typeof columns)[number]["dim"]): Fragment =>
		dim.kind === "time" && (dim.storage === "timestamptz" || dim.storage === "date")
			? ident("f", dim.column)
			: value(id, dim);
	const sorts: Sort[] = [
		...ask.order.map(([n, dir]): Sort => {
			const dim = def.dimensions[n];
			const by = dim === undefined ? sql`NULL` : ordered(`${query.source}.${n}`, dim);
			return dim?.kind === "string" ? keySort(b.dialect, by, dir) : { by, dir };
		}),
		...ask.key.map((k) => keySort(b.dialect, ident("f", k), "asc")),
	];
	// Each place as text, which the next page's tests compare to the value it reads as.
	const places = sorts.map((s) => b.dialect.cast(s.column ?? s.by, "text"));
	const memberTimes = def.records?.time === "member";
	const select = join([
		...columns.map((c) =>
			memberTimes && c.dim.kind === "time" ? memberSql(b, p.scope, c.id).sql : value(c.id, c.dim),
		),
		...places,
	]);
	const order = join(sorts.map((s) => sql`${s.by} ${DIR[s.dir]}`));
	const statement = (test: Fragment, take: number) =>
		sql`SELECT ${select} FROM ${p.from} WHERE ${p.where} AND ${test} ORDER BY ${order} LIMIT ${keyword(String(take))}`;
	return { pass, columns, sorts, statement, memberTimes };
}

/**
 * A page of the rows behind a query, ungrouped: ordered by the records order, then the
 * source's key, so pages never overlap or skip a row. Time columns default to instants. A page
 * after another starts where it ended, by keyset, not by counting the rows before it: each of
 * its tests (`pagesAfter`) is read in turn until the page is full.
 */
export async function sqlRecords(base: SqlBase, ask: RecordsAsk): Promise<RecordRows> {
	const { pass, columns, sorts, statement, memberTimes } = pageSql(base, ask);
	const want = ask.page.limit + 1;
	const tests = ask.page.after === undefined ? [sql`TRUE`] : pagesAfter(sorts, ask.page.after);
	const raw: (readonly unknown[])[] = [];
	for (const test of tests) {
		if (raw.length >= want) break;
		// oxlint-disable-next-line no-await-in-loop -- the next range only when the page is not full
		raw.push(...(await read(pass, statement(test, want - raw.length))));
	}
	return {
		rows: raw.map((r) => columns.map((c, i) => decode(c, r[i], memberTimes))),
		at: raw.map((r) => r.slice(columns.length).map((v, i) => primitive(v, `order ${i + 1}`))),
	};
}
