import { mergeOf } from "./numbers";
import type { Level, OrderBy } from "./reader";
import { type Decoded, decodeRow, type Layout, primitive } from "./shape";
import { type Fragment, ident, join, keyword, sql } from "./sql";
import type { Prepared } from "./statement";

type Series = NonNullable<Level["series"]>;

const DIR = { asc: keyword("ASC NULLS LAST"), desc: keyword("DESC NULLS LAST") } as const;

/** The order of a series' groups: its entries, then the keys. */
const groupOrder = (series: Series, keys: number): OrderBy[] => [
	...(series.order ?? []),
	...Array.from({ length: keys }, (_v, i): OrderBy => ({ by: { dimension: i }, dir: "asc" })),
];

const parts = (p: Prepared) => p.measures.flatMap((m) => m.parts?.aggs ?? []);
const labelled = (p: Prepared) => p.keys.flatMap((k) => (k.label === undefined ? [] : [k.label]));
const seriesName = (prefix: string, i: number) => `series_${prefix}${i}`;

/**
 * A series level's grouped columns, its last `keys` (the keys) named for `seriesSql` to
 * partition by: so no window repeats an expression a parameter is in, which Postgres would not
 * match to the grouped column.
 */
export const seriesKeys = (grouped: readonly Fragment[], keys: number): Fragment[] =>
	grouped.map((column, i) => {
		const k = i - (grouped.length - keys);
		return k < 0 ? column : sql`${column} AS ${ident(seriesName("k", k))}`;
	});

/**
 * The columns a time series level's grouped rows read after the measures, by name, for
 * `seriesSql` to read over its groups: the labels and every measure's parts.
 */
export function seriesCols(p: Prepared): Fragment[] {
	return [
		...labelled(p).map((label, i) => sql`${label} AS ${ident(seriesName("l", i))}`),
		...parts(p).map((part, j) => sql`${part.agg} AS ${ident(seriesName("q", j))}`),
	];
}

/** Each group's labels and measures over every bucket, and the values its rank orders by. */
function groupCols(p: Prepared, series: Series): Fragment[] {
	const over = sql` OVER (PARTITION BY ${join(p.keys.map((_k, i) => ident("w", seriesName("k", i))))})`;
	const labels = labelled(p).map((_l, i) => sql`min(${ident("w", seriesName("l", i))})${over}`);
	let next = 0;
	const finished = p.measures.map((m) => {
		const own = m.parts?.aggs ?? [];
		const values = own.map((a, j) => mergeOf(a, ident("w", seriesName("q", next + j)), over));
		next += own.length;
		const finish = m.parts?.finish;
		if (finish === undefined) throw new TypeError("A series reads measures with parts only.");
		return finish(values);
	});
	const order = groupOrder(series, p.keys.length).map((entry, i) => {
		const value =
			"dimension" in entry.by
				? ident("w", seriesName("k", entry.by.dimension))
				: finished[entry.by.measure]?.order;
		if (value === undefined) throw new TypeError("The database cannot rank by this measure.");
		return sql`${value} AS ${ident(seriesName("o", i))}`;
	});
	return [...labels, ...finished.flatMap((f) => f.sql), ...order];
}

/**
 * A series level's statement over its grouped rows (`body`): each row led by its group's rank,
 * then its group's labels and measures over every bucket, cut to the rows of the first `take`
 * groups. Groups tie on no key, so the rank numbers them.
 */
export function seriesSql(p: Prepared, series: Series, body: Fragment): Fragment {
	const valued = sql`SELECT ${join(groupCols(p, series))}, ${ident("w")}.* FROM (${body}) AS ${ident("w")}`;
	const order = groupOrder(series, p.keys.length).map(
		(entry, i) => sql`${ident("v", seriesName("o", i))} ${DIR[entry.dir]}`,
	);
	const rank = sql`dense_rank() OVER (ORDER BY ${join(order)})`;
	const ranked = sql`SELECT ${rank} AS ${ident("rank")}, ${ident("v")}.* FROM (${valued}) AS ${ident("v")}`;
	if (series.take === undefined) return ranked;
	const take = keyword(String(series.take));
	return sql`SELECT * FROM (${ranked}) AS ${ident("r")} WHERE ${ident("r", "rank")} <= ${take}`;
}

/** A series level's row: its group's rank, its own columns decoded, and its group's columns. */
export type SeriesRow = { rank: number; row: Decoded; group: readonly unknown[] };

/** How a series level's statement was written: from `p`, laid out as `layout`. */
export type SeriesShape = { p: Prepared; layout: Layout; series: Series; extra: number };

/**
 * Each row of a series level: [rank][group's columns][order values][own columns]
 * [`seriesCols`][`extra` columns].
 */
export function seriesRows(shape: SeriesShape, rows: readonly (readonly unknown[])[]): SeriesRow[] {
	const { p, layout, series, extra } = shape;
	const group = labelled(p).length + p.measures.reduce((n, m) => n + m.sql.length, 0);
	const start = 1 + group + groupOrder(series, p.keys.length).length;
	const after = labelled(p).length + parts(p).length + extra;
	return rows.map((raw) => ({
		rank: Number(primitive(raw[0], "rank")),
		row: decodeRow(layout, raw.slice(start, raw.length - after)),
		group: raw.slice(1, 1 + group),
	}));
}

/** Each group of a series level's rows, in rank order: its key, labels and measures over every bucket. */
export function seriesGroups(layout: Layout, rows: readonly SeriesRow[]): Decoded[] {
	const byRank = new Map<number, Decoded>();
	for (const { rank, row, group } of rows) {
		if (!byRank.has(rank))
			byRank.set(rank, decodeRow({ ...layout, bucket: false }, [...row.key, ...group]));
	}
	return [...byRank.entries()].toSorted(([a], [b]) => a - b).map(([, g]) => g);
}
