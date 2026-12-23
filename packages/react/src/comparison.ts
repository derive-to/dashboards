import type {
	ResultCell,
	ResultColumn,
	TileAnswer,
	TileResult,
	TimeAxis,
	TimeBucket,
} from "@derive-to/dashboards-core";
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

const groupsOf = (answer: TileAnswer) => answer.columns.filter((column) => !isValue(column));

/** The columns the queries are joined on, each with the name of every value any of them has. */
const groupColumns = (answers: readonly [TileAnswer, ...TileAnswer[]]) =>
	groupsOf(answers[0]).map((column, at) => {
		const named = answers.flatMap((answer) => Object.entries(groupsOf(answer)[at]?.labels ?? {}));
		return named.length === 0 ? column : { ...column, labels: Object.fromEntries(named) };
	});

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

/** A bucket's own name, said by nothing in an answer: it has no row, so no value. */
const NO_BUCKET = "";

/**
 * The time axis of every query drawn: a day only one of them has keeps its place. Queries by
 * another grain name other buckets, which are not of this axis. The period before is read place
 * for place, so its buckets move with those they stand beside.
 */
function axisOf(
	main: TileAnswer,
	others: readonly TileAnswer[],
): Pick<TileAnswer, "time" | "compare"> {
	const { time, compare } = main;
	if (time === undefined) return {};
	const all = new Map<string, TimeBucket>();
	const axes = [time, ...others.flatMap((o) => (o.time?.grain === time.grain ? [o.time] : []))];
	for (const bucket of axes.flatMap((axis) => axis.buckets))
		if (!all.has(bucket.label)) all.set(bucket.label, bucket);
	if (all.size === time.buckets.length) return {};
	const buckets = [...all.values()].toSorted((a, b) => Date.parse(a.from) - Date.parse(b.from));
	const axis: TimeAxis = { ...time, buckets };
	if (compare?.time === undefined) return { time: axis };
	const places = new Map(time.buckets.map((bucket, place) => [bucket.label, place]));
	const before = buckets.map(
		(bucket) =>
			compare.time?.buckets[places.get(bucket.label) ?? -1] ?? { ...bucket, label: NO_BUCKET },
	);
	return { time: axis, compare: { ...compare, time: { ...compare.time, buckets: before } } };
}

/** A tile's answer with the lines of the queries drawn beside it; as it is where it has none. */
export function joined(main: TileResult | undefined): Joined | TileResult | undefined {
	if (main === undefined || "error" in main) return main;
	const others = main.comparisonSeries ?? [];
	if (others.length === 0) return main;
	const made: Join = {
		columns: groupColumns([main, ...others.map(({ answer }) => answer)]),
		groups: new Map(),
		origins: new Map(),
	};
	join(made, main);
	for (const { query, answer } of others) join(made, answer, query);
	// A group one of the queries has no row of has no value of it.
	const rows = [...made.groups.values()];
	for (const row of rows) for (const i of made.columns.keys()) row[i] ??= null;
	return {
		...main,
		...axisOf(
			main,
			others.map(({ answer }) => answer),
		),
		columns: made.columns,
		rows,
		seriesOrigins: made.origins,
	};
}
