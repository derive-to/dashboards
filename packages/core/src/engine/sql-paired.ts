import { canonical } from "../value/canonical";
import { prepare } from "./prepare";
import { groupsLevel } from "./rank";
import { decodeLevel, layoutOf, read } from "./read";
import type { Level, LevelRead, PeriodRead, Reads } from "./reader";
import type { SqlBase, SqlPass } from "./sql-pass";
import { type PairAsk, pairedSql, periodsOf } from "./sql-periods";
import { sqlReads } from "./sql-reads";
import { type Entry, grouped, isGroups, pairable, served } from "./sql-stash";
import type { Prepared } from "./statement";

/** One pair of periods being read: the paired statement's parts, each period's own reads. */
type Pair = {
	base: SqlBase;
	p: Prepared;
	first: SqlPass;
	second: PeriodRead;
	own: readonly [Reads, Reads];
	stash: Entry[];
};

/**
 * Reads level `l` of the period asked and the comparison period's matching level in one
 * statement: returns the first's, and stashes the second's for its reads to find.
 */
async function readBoth(pair: Pair, l: Level): Promise<LevelRead> {
	const { base, p, own, stash } = pair;
	const groups = isGroups(l, p);
	const totals = l.totals === true;
	const ranks = (i: number) => own[1].ranks(i);
	const later = groups ? groupsLevel(pair.second.query, ranks, base.input.maxRows, totals) : l;
	const cover = groups && !totals && own[0].narrows === true;
	const ask: PairAsk = { first: l, second: later, cover };
	const nan = p.nan === undefined ? 0 : 1;
	const rows = await read(base, pairedSql(base.b, p, ask));
	const layout = layoutOf(pair.first, p, l);
	const width = layout.measures.reduce((sum, m) => sum + m.width, 0) + nan;
	const ungrouped = !grouped(l, p) && l.nonEmpty !== true;
	const empty = ungrouped ? Array.from({ length: width }, () => null) : undefined;
	const [rows0, rows1] = periodsOf(ask, rows, nan, empty);
	const [read0, read1] = [
		decodeLevel(layout, l, rows0, nan),
		decodeLevel(layout, later, rows1, nan),
	];
	const keys = (some: LevelRead["rows"]) => new Set(some.map((r) => canonical(r.key)));
	const complete = later.take === undefined || read1.rows.length < later.take;
	const covered = cover ? { cover: keys(read0.rows) } : {};
	stash.unshift({ ...read1, level: later, complete, ...covered });
	return read0;
}

/**
 * The reads of a query (`first`) and of its comparison period's query (`second`), when their
 * spans share no instant: each level the first reads (`pairable`) is one statement that reads
 * the comparison period's matching level too, grouped first by the row's period, and the
 * comparison period's reads find it there; a level they do not find is read alone. The first
 * must read before the second (`Reads.paired`).
 */
export function pairReads(
	base: SqlBase,
	first: PeriodRead,
	second: PeriodRead,
): readonly [Reads, Reads] | undefined {
	const [a, b] = [first.span, second.span];
	if (a === undefined || b === undefined || !(a.to <= b.from || b.to <= a.from)) return undefined;
	const passOf = (q: PeriodRead): SqlPass => ({
		...base,
		...q,
		p: prepare(base.b, q.query, q.span),
	});
	const pass = passOf(first);
	const own = [sqlReads(pass), sqlReads(passOf(second))] as const;
	const p = prepare(base.b, first.query, a, [a, b]);
	const pair: Pair = { base, p, first: pass, second, own, stash: [] };
	const find = (l: Level) => pair.stash.map((e) => served(e, l)).find((r) => r !== undefined);
	return [
		{ ...own[0], level: (l) => (pairable(l, p, first) ? readBoth(pair, l) : own[0].level(l)) },
		{
			...own[1],
			paired: true,
			level: (l) => {
				const found = find(l);
				return found === undefined ? own[1].level(l) : Promise.resolve(found);
			},
		},
	];
}
