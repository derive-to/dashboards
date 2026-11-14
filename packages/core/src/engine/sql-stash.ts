import { readsTotal } from "../result/calc";
import { canonical } from "../value/canonical";
import type { Level, LevelRead, PeriodRead } from "./reader";
import type { Prepared } from "./statement";

/**
 * What the comparison period's reads find, read by the statement of a level of the period
 * asked (`sql-paired.ts`): its level, rows and total; `cover`, the keys its rows were kept to;
 * `complete`, that its `take` cut none of them.
 */
export type Entry = LevelRead & { level: Level; cover?: ReadonlySet<string>; complete: boolean };

/** Whether a level reads a query's groups: by its keys, without the bucket. */
export const isGroups = (l: Level, p: Prepared) => !l.bucket && l.keys && p.keys.length > 0;

/** Whether a level groups its rows by anything but the period. */
export const grouped = (l: Level, p: Prepared) =>
	(l.keys && p.keys.length > 0) || (l.bucket && p.bucket !== undefined);

/**
 * Whether a level of the period asked is read with the comparison period's: not a series nor
 * restricted to some groups; the groups, whatever their cut; anything else only where the
 * comparison period reads it too (the query has no limit, or returns or reads its total).
 */
export function pairable(l: Level, p: Prepared, { query }: PeriodRead): boolean {
	if (l.series !== undefined || l.restrict !== undefined) return false;
	if (isGroups(l, p)) return true;
	return query.limit === undefined || query.total === true || readsTotal(query);
}

/** Whether `l` reads what `entry` read, but for its order and cut: any order, or the same. */
function fits(entry: Entry, l: Level): boolean {
	const { level } = entry;
	const same = (k: "bucket" | "keys" | "nonEmpty") => (l[k] === true) === (level[k] === true);
	const ordered = l.order === undefined || canonical(l.order) === canonical(level.order ?? null);
	return (
		entry.complete &&
		same("bucket") &&
		same("keys") &&
		same("nonEmpty") &&
		l.series === undefined &&
		l.totals !== true &&
		ordered
	);
}

/** An entry's rows of the groups `restrict` keeps, when its cover holds all of them. */
function restricted(entry: Entry, l: Level): LevelRead | undefined {
	const { restrict } = l;
	const { cover } = entry;
	if (restrict === undefined) return cover === undefined ? { rows: entry.rows } : undefined;
	const wanted = new Set(restrict.keys.map((k) => canonical(k)));
	if (restrict.negate || (cover !== undefined && [...wanted].some((k) => !cover.has(k))))
		return undefined;
	const rows = entry.rows.filter((r) => wanted.has(canonical(r.key)));
	return { rows: rows.slice(0, l.take ?? Infinity) };
}

/**
 * The comparison period's read of `l`, found in an entry: the very level the entry read, or,
 * when it read every group it holds (`complete`), the same rows in any order, or those of
 * some groups its cover holds.
 */
export function served(entry: Entry, l: Level): LevelRead | undefined {
	if (entry.cover === undefined && canonical(l) === canonical(entry.level))
		return { rows: entry.rows, ...(entry.total === undefined ? {} : { total: entry.total }) };
	return fits(entry, l) ? restricted(entry, l) : undefined;
}
