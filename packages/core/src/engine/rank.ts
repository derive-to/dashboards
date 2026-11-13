import { aliasPart } from "../query/alias";
import type { Cell, WireQuery } from "../query/types";
import type { Group, Key } from "../result/order";
import { canonical } from "../value/canonical";
import { levelRows, type Pass } from "./read";
import { previousByKey, type Refs, totalRefs } from "./refs";
import { labelling, rank, withCalcs } from "./shape";
import { type Fragment, keyword, sql } from "./sql";

/** A kept group, with the measure columns it was read with. */
type Kept = Group<Cell[]> & { raw: readonly unknown[] };

/** The groups a query keeps, whether any were left out for Other, and whether the cap cut it. */
export type Ranked = {
	kept: Kept[];
	dropped: boolean;
	truncated: boolean;
	relabel: (key: Key) => Cell[];
};

const ASC = keyword("ASC NULLS LAST");
const DESC = keyword("DESC NULLS LAST");

type Entry = NonNullable<WireQuery["order"]>[number];

function entryOrder(pass: Pass, entry: Entry): Fragment | undefined {
	const { kind, index } = aliasPart(entry.by);
	const dir = entry.dir === "asc" ? ASC : DESC;
	if (kind === "dimension") return sql`${keyword(String(index + 1))} ${dir}`;
	const order = kind === "measure" ? pass.p.measures[index]?.order : undefined;
	return order === undefined ? undefined : sql`${order} ${dir}`;
}

/**
 * The ORDER BY that ranks groups in the database exactly as the shape step would: each order
 * entry, nulls last, then the keys. Undefined when an entry is an avg, ratio, percentile or
 * calc, which rank from their operands in the shape step.
 */
function rankOrder(pass: Pass): Fragment[] | undefined {
	const { query, p } = pass;
	const entries: readonly Entry[] =
		query.order ?? (query.limit === undefined ? [] : [{ by: "m1", dir: "desc" }]);
	const parts = entries.map((entry) => entryOrder(pass, entry));
	if (parts.some((part) => part === undefined)) return undefined;
	const keys = p.keys.map((_k, i) => sql`${keyword(String(i + 1))} ${ASC}`);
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

/**
 * Every group over the whole range, ranked and cut to the limit, with each group's label. A
 * calc's total is of the whole range and its previous row is the group's in the comparison period.
 * More groups than the cap is `truncated`: cut in rank order when the database ranked, and
 * no groups at all when ranking needs every group, so a cut never shows the wrong top.
 */
export async function ranked(pass: Pass, refs: Refs): Promise<Ranked> {
	const { query } = pass;
	const cap = pass.input.maxRows;
	const order = rankOrder(pass);
	const { want, take } = groupsToRead(query, order !== undefined, cap);
	const groups = await levelRows(pass, {
		bucket: false,
		keys: true,
		...(order === undefined ? {} : { order }),
		...(take === undefined ? {} : { take }),
	});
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
