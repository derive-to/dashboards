import { filterSql } from "./filter";
import { bound } from "./measure";
import { prepare } from "./prepare";
import type { Level, OrderBy, Split } from "./reader";
import { type Fragment, ident, sql } from "./sql";
import type { SqlPass } from "./sql-pass";
import { levelSql, type Prepared } from "./statement";

/**
 * The rows a split reads (`split.rows`) in the pass's period, with the mark as the first key:
 * 1 where the folded dimension keeps the row's value, 0 where it does not, and that
 * dimension's key null where 0.
 */
function marked(pass: SqlPass, split: Split): Prepared {
	const p = prepare(pass.b, split.rows, pass.span);
	const test = filterSql(pass.b, p.scope, bound(split.kept) ?? { all: [] });
	// A row the test is unknown for is in neither query's rows.
	const where = sql`${p.where} AND (${test}) IS NOT NULL`;
	const mark = sql`CASE WHEN ${test} THEN 1 ELSE 0 END`;
	const staged =
		p.staged === undefined ? undefined : { ...p.staged, keys: [...p.staged.keys, mark] };
	const flag = staged === undefined ? mark : ident("g", `k${staged.keys.length - 1}`);
	const keep = staged === undefined ? test : sql`${flag} = 1`;
	const keys = [
		{ sql: flag, type: "number" as const },
		...p.keys.map((k, i) =>
			i === split.index ? { ...k, sql: sql`CASE WHEN ${keep} THEN ${k.sql} END` } : k,
		),
	];
	return { ...p, where, keys, staged };
}

/** An order over the marked rows: marked rows first, then `order` past the mark's key. */
const markedOrder = (order: readonly OrderBy[] | undefined): OrderBy[] => [
	{ by: { dimension: 0 }, dir: "desc" },
	...(order ?? []).map((o) =>
		"dimension" in o.by ? { by: { dimension: o.by.dimension + 1 }, dir: o.dir } : o,
	),
];

/** A series' groups over the marked rows: marked groups first, each query's `take` read for both. */
function markedSeries(series: NonNullable<Level["series"]>): NonNullable<Level["series"]> {
	const take = series.take === undefined ? {} : { take: series.take * 2 };
	return { order: markedOrder(series.order), ...take };
}

/** The statement's level: marked rows first, each query's `take` read for both. */
function markedLevel(l: Level): Level {
	const series = l.series === undefined ? {} : { series: markedSeries(l.series) };
	if (l.take === undefined) return { ...l, ...series };
	return { ...l, ...series, order: markedOrder(l.order), take: l.take * 2 };
}

/** The statement that reads level `l` of the kept query and Other's matching level at once. */
export function markedSql(
	pass: SqlPass,
	split: Split,
	l: Level,
): { p: Prepared; body: Fragment; level: Level } {
	const p = marked(pass, split);
	const level = markedLevel(l);
	return { p, body: levelSql(pass.b, p, level), level };
}
