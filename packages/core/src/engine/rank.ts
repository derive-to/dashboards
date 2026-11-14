import { aliasPart } from "../query/alias";
import type { Cell, WireQuery } from "../query/types";
import type { Group, Key } from "../result/order";
import { canonical } from "../value/canonical";
import type { Level, OrderBy, Pass } from "./reader";
import { previousByKey, type Refs, totalRefs } from "./refs";
import { type Decoded, labelling, rank, withCalcs } from "./shape";

/** A kept group, with the measure columns it was read with. */
type Kept = Group<Cell[]> & { raw: readonly unknown[] };

/** The groups a query keeps, whether any were left out for Other, and whether the cap cut it. */
export type Ranked = {
	kept: Kept[];
	dropped: boolean;
	truncated: boolean;
	relabel: (key: Key) => Cell[];
};

type Entry = NonNullable<WireQuery["order"]>[number];

/** Whether the store ranks groups by measure `index` exactly as the shape step would. */
type Ranks = (index: number) => boolean;

function entryOrder(ranks: Ranks, entry: Entry): OrderBy | undefined {
	const { kind, index } = aliasPart(entry.by);
	if (kind === "dimension") return { by: { dimension: index }, dir: entry.dir };
	return kind === "measure" && ranks(index)
		? { by: { measure: index }, dir: entry.dir }
		: undefined;
}

/**
 * The order that ranks groups in the store exactly as the shape step would: each order
 * entry, nulls last, then the keys. Undefined when an entry is an avg, ratio, percentile or
 * calc, which rank from their operands in the shape step.
 */
function rankOrder(query: WireQuery, ranks: Ranks): OrderBy[] | undefined {
	const entries: readonly Entry[] =
		query.order ?? (query.limit === undefined ? [] : [{ by: "m1", dir: "desc" }]);
	const parts = entries.map((entry) => entryOrder(ranks, entry));
	if (parts.some((part) => part === undefined)) return undefined;
	const keys = (query.dimensions ?? []).map(
		(_d, i): OrderBy => ({ by: { dimension: i }, dir: "asc" }),
	);
	return [...parts.filter((part) => part !== undefined), ...keys];
}

/**
 * How many groups to read. Ranked in the database: the groups wanted and one more, to know
 * whether any were left out. Ranked here: every group, up to the cap and one more.
 */
function groupsToRead(query: WireQuery, ordered: boolean, cap: number | undefined) {
	const want = Math.min(query.limit ?? Infinity, cap ?? Infinity);
	const take = ordered ? want + 1 : (cap ?? Infinity) + 1;
	return { want, take: Number.isFinite(take) ? take : undefined };
}

/**
 * Whether the cap cut the groups. Ranked here, any group past the cap is a cut; ranked in the
 * database, only a limit past the cap (or no limit) is, since a limit within it reads limit + 1.
 */
function isCut(query: WireQuery, ordered: boolean, cap: number | undefined, read: number): boolean {
	if (cap === undefined || read <= cap) return false;
	return !ordered || query.limit === undefined || query.limit > cap;
}

/** The groups of a query as the database ranked them (or not), and with `totals`, their total. */
export type Groups = { groups: Decoded[]; order: readonly OrderBy[] | undefined; total?: Decoded };

/**
 * The level that reads a query's groups over the whole range, every one of them (`readGroups`
 * restricts it to those `within`): ranked and cut in the store when it ranks by every order
 * entry (`ranks`), and with `totals`, the measures over every group beside them.
 */
export function groupsLevel(
	query: WireQuery,
	ranks: Ranks,
	cap: number | undefined,
	totals: boolean,
): Level {
	const order = rankOrder(query, ranks);
	const { take } = groupsToRead(query, order !== undefined, cap);
	return {
		bucket: false,
		keys: true,
		...(order === undefined ? {} : { order }),
		...(take === undefined ? {} : { take }),
		...(totals ? { totals } : {}),
	};
}

/**
 * Every group over the whole range (only those `within`, without totals): ranked and cut in
 * the database when it can rank them, and with `totals`, the measures over every group read
 * beside them, before the cut.
 */
export async function readGroups(pass: Pass, totals: boolean): Promise<Groups> {
	const level = groupsLevel(pass.query, (i) => pass.reads.ranks(i), pass.input.maxRows, totals);
	// Totals read every group; only without them may a comparison period read its own few.
	const within = pass.within === undefined || totals ? undefined : pass.within;
	const restrict = within === undefined ? {} : { restrict: { keys: within, negate: false } };
	const read = await pass.reads.level({ ...level, ...restrict });
	const { order } = level;
	return { groups: read.rows, order, ...(read.total === undefined ? {} : { total: read.total }) };
}

/**
 * A time series' rows with its groups, in one read (`Level.series`): the groups `readGroups`
 * would read, each over every bucket, and the rows by bucket of those groups alone.
 */
export async function readSeries(pass: Pass): Promise<{ read: Groups; rows: Decoded[] }> {
	const order = rankOrder(pass.query, (i) => pass.reads.ranks(i));
	const { take } = groupsToRead(pass.query, order !== undefined, pass.input.maxRows);
	const { within } = pass;
	const read = await pass.reads.level({
		bucket: true,
		keys: true,
		...(within === undefined ? {} : { restrict: { keys: within, negate: false } }),
		series: { ...(order === undefined ? {} : { order }), ...(take === undefined ? {} : { take }) },
	});
	return { read: { groups: read.groups ?? [], order }, rows: read.rows };
}

/**
 * Every group over the whole range, ranked and cut to the limit, with each group's label. A
 * calc's total is of the whole range and its previous row is the group's in the comparison period.
 * More groups than the cap is `truncated`: cut in rank order when the database ranked, and
 * no groups at all when ranking needs every group, so a cut never shows the wrong top.
 */
export async function ranked(pass: Pass, refs: Refs, read: Groups): Promise<Ranked> {
	const { query } = pass;
	const cap = pass.input.maxRows;
	const { groups, order } = read;
	const { want } = groupsToRead(query, order !== undefined, cap);
	const relabel = labelling(groups);
	const truncated = isCut(query, order !== undefined, cap, groups.length);
	if (truncated && order === undefined) return { kept: [], dropped: false, truncated, relabel };
	const previous = await previousByKey(
		pass,
		groups.map((g) => g.key),
	);
	const values = (g: (typeof groups)[number]) => {
		const before = previous.get(canonical(g.key));
		return withCalcs(query, g.cells, {
			...totalRefs(refs),
			...(before === undefined ? {} : { previous: before }),
		});
	};
	const all = rank(
		query,
		groups.map((g) => ({ key: g.key, value: values(g), raw: g.raw })),
	);
	const kept = all.slice(0, want);
	return { kept, dropped: !truncated && all.length > kept.length, truncated, relabel };
}
