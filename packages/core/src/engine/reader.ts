import type { WireFilter } from "../query/filter";
import type { Kept } from "../query/segments";
import type { WireQuery } from "../query/types";
import type { Span } from "../time/range";
import type { Primitive, SourceName } from "../types/primitives";
import type { AccessPlan } from "./plan";
import type { RecordPage } from "./record-layout";
import type { Decoded } from "./shape";
import type { EngineInput } from "./types";

/** A level's rows ranked by a dimension's key or a measure's value, nulls last. */
export type OrderBy = { by: { dimension: number } | { measure: number }; dir: "asc" | "desc" };

/** One read of a query's rows: grouped by the bucket and keys asked, restricted, ranked, cut. */
export type Level = {
	bucket: boolean;
	keys: boolean;
	/** Only the rows whose key is (or, negated, is not) one of these. */
	restrict?: { keys: readonly (readonly Primitive[])[]; negate: boolean };
	/** One row per group present: no row at all when nothing matched. */
	nonEmpty?: boolean;
	/** Ranked by the store: in this order, then cut to `take` groups. */
	order?: readonly OrderBy[];
	take?: number;
	/** Each row also carries the measures over every group, before any cut: the total. */
	totals?: boolean;
	/**
	 * A time series (`bucket` and `keys`) read with its groups, when every measure merges
	 * (`Reads.windowTotals`): each row also carries its group's measures over every bucket, and
	 * only the rows of the first `take` groups, in `order` then by key, are read.
	 */
	series?: { order?: readonly OrderBy[]; take?: number };
};

/** `groups`: with `Level.series`, each group read, over every bucket, in rank order. */
export type LevelRead = { rows: Decoded[]; total?: Decoded; groups?: Decoded[] };

/**
 * How one query's levels are read. Every reader reads plain levels; the SQL reader also has
 * shapes no other store gives, each a flag or an optional function, never a different answer.
 */
export type Reads = {
	level(level: Level): Promise<LevelRead>;
	/** Whether the store ranks groups by measure `index` exactly as the shape step would. */
	ranks(index: number): boolean;
	/**
	 * Whether a grouped level can carry its total (`Level.totals`), as windows over the groups,
	 * and a time series its groups (`Level.series`).
	 */
	windowTotals: boolean;
	/** Other as the total less the kept groups, column by column, when every measure adds up. */
	lessKept?: (total: Decoded, kept: readonly (readonly unknown[])[]) => Decoded;
	/**
	 * Whether a level restricted to some groups still sees every NaN the query would refuse
	 * (here, none is counted): then a comparison period reads only the groups of the period asked.
	 */
	narrows?: boolean;
	/**
	 * A comparison period's reads that find levels in the statements of the period asked
	 * (`Store.pair`): read after the period asked, never at once with it.
	 */
	paired?: boolean;
};

/** What a records page reads, decided before the store: the shaped query and the page. */
export type RecordsAsk = {
	/** The query, its dimensions the records columns in order. */
	query: WireQuery;
	span: Span | undefined;
	order: readonly (readonly [string, "asc" | "desc"])[];
	key: readonly string[];
	/**
	 * At most `limit` rows, and one more to tell whether there are others; with `after`, those
	 * after this place in the order: the last row's value of each order column, then of each
	 * key column, as the store gave it (`RecordRows.at`).
	 */
	page: { limit: number; after?: readonly Primitive[] };
};

/** A records page's rows as cells by column, and where each is in the order (`RecordsAsk.page`). */
export type RecordRows = { rows: RecordPage["rows"]; at: Primitive[][] };

/** A query in one period, as `Store.pair` takes it. */
export type PeriodRead = { query: WireQuery; span: Span | undefined };

/** One request's reads from one store. */
export type Store = {
	reads(query: WireQuery, span: Span | undefined): Reads;
	/** Every source read so far, sorted: what the receipt names. */
	sources(): SourceName[];
	/** The rows of a records page, `limit` and one more, as cells by column. */
	records(ask: RecordsAsk): Promise<RecordRows>;
	/**
	 * The reads of a query and of its comparison period's query, when the store reads both
	 * periods in one statement per level; the first's are read before the second's.
	 */
	pair?(first: PeriodRead, second: PeriodRead): readonly [Reads, Reads] | undefined;
	/** Every limited dimension's kept values in one read, when the store can rank them so. */
	keptBySets?(query: WireQuery): Promise<{ kept: Kept; truncated: boolean } | undefined>;
};

/**
 * A segmented query's kept rows (`main`) and Other's (`other`), both of `rows`: main's are the
 * ones `kept` holds for, Other's the ones it does not, `index` the dimension Other folds.
 */
export type Split = {
	main: WireQuery;
	other: WireQuery;
	rows: WireQuery;
	index: number;
	kept: WireFilter;
};

/** How the engine reads: a SQL database through a session, or a host's own data layer. */
export type Reader = {
	open(input: EngineInput, plan: AccessPlan): Store;
	/**
	 * A reader that reads each level of `split.main` and the matching level of `split.other` in
	 * one read of their rows, when the store can; every other read as this reader does.
	 */
	split?(split: Split): Reader;
	/** Whether independent reads may run at once: a SQL session runs one statement at a time. */
	concurrent?: boolean;
};

/** One query being answered: its request, plan, range and reads. */
export type Pass = {
	input: EngineInput;
	plan: AccessPlan;
	query: WireQuery;
	span: Span | undefined;
	reads: Reads;
	/** The comparison period's pass, when a calc reads it. */
	previous?: Pass;
	/** The pass whose rows totals and `total` refs read, when not this one: the uncut query's. */
	whole?: Pass;
	/** Whether its independent reads may run at once (`Reader.concurrent`). */
	concurrent?: boolean;
	/**
	 * Only these groups' rows are wanted: the comparison period of a grouped query keeps only the
	 * groups the period asked has, so it reads no others. It reads no Other of its own.
	 */
	within?: readonly (readonly Primitive[])[];
};

/** Both reads, at once when they may run so, else the first and then the second. */
export async function both<A, B>(
	concurrent: boolean | undefined,
	a: () => Promise<A> | A,
	b: () => Promise<B> | B,
): Promise<[A, B]> {
	if (concurrent === true) return Promise.all([a(), b()]);
	const first = await a();
	return [first, await b()];
}

/** Every item's read, at once when they may run so, else one after another. */
export async function each<T, R>(
	concurrent: boolean | undefined,
	items: readonly T[],
	f: (item: T) => Promise<R>,
): Promise<R[]> {
	if (concurrent === true) return Promise.all(items.map((item) => f(item)));
	const out: R[] = [];
	// oxlint-disable-next-line no-await-in-loop -- one session, one statement at a time
	for (const item of items) out.push(await f(item));
	return out;
}

/** One level's rows, decoded. */
export async function levelRows(pass: Pass, level: Level): Promise<Decoded[]> {
	return (await pass.reads.level(level)).rows;
}
