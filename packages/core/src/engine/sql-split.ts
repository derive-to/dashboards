import { filterSql } from "./filter";
import { bound } from "./measure";
import { prepare } from "./prepare";
import { measureLayout, read, refuseNaN } from "./read";
import type { Level, LevelRead, OrderBy, Reads, Split, Store } from "./reader";
import { type Decoded, decodeRow, type Layout } from "./shape";
import { ident, sql } from "./sql";
import type { SqlBase, SqlPass } from "./sql-pass";
import { sqlReads } from "./sql-reads";
import { levelSql, type Prepared } from "./statement";

/**
 * A segmented query's kept rows and Other's in one statement (`split`): the rows both read,
 * grouped first by whether the folded dimension keeps the row's value (1) or not (0), with
 * that dimension's key null where it does not. So the fact is read once for both, and each
 * level of Other is the matching level of the kept query's rows marked 0, the folded key left out.
 */
export type SplitState = Split & { stash: Map<string, LevelRead> };

/** A level as a key: what the kept query's level predicts Other will read. */
const levelKey = (l: Level): string =>
	JSON.stringify([
		l.bucket,
		l.keys,
		l.restrict ?? null,
		l.nonEmpty === true,
		l.totals === true,
		l.take ?? null,
		l.order?.map((o) => ["dimension" in o.by ? o.by.dimension : `m${o.by.measure}`, o.dir]) ?? null,
	]);

/** A grouped level of every row, ranked or not: one the split reads for both queries. */
const splits = (l: Level): boolean =>
	l.keys &&
	l.restrict === undefined &&
	l.totals !== true &&
	l.nonEmpty !== true &&
	!(l.bucket && l.take !== undefined);

/** Other's order: the kept query's without the folded dimension, later dimensions one down. */
function otherOrder(order: readonly OrderBy[], index: number): OrderBy[] {
	return order.flatMap((o): OrderBy[] => {
		if (!("dimension" in o.by)) return [o];
		const d = o.by.dimension;
		if (d === index) return [];
		return [{ by: { dimension: d > index ? d - 1 : d }, dir: o.dir }];
	});
}

/** The level Other reads where the kept query reads `l`. */
const otherLevel = (l: Level, index: number): Level => ({
	...l,
	...(l.order === undefined ? {} : { order: otherOrder(l.order, index) }),
});

/** The rows' statement parts with the mark as the first key and the folded key null where 0. */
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

/** The statement's level: marked rows first, each query's `take` read for both. */
function markedLevel(l: Level): Level {
	if (l.take === undefined) return l;
	const order: OrderBy[] = [
		{ by: { dimension: 0 }, dir: "desc" },
		...(l.order ?? []).map((o) =>
			"dimension" in o.by ? { by: { dimension: o.by.dimension + 1 }, dir: o.dir } : o,
		),
	];
	return { ...l, order, take: l.take * 2 };
}

const without = <T>(values: readonly T[], drop: readonly number[]): T[] =>
	values.filter((_v, j) => !drop.includes(j));

/**
 * Reads a level of the kept query and Other's matching level in one statement: returns the
 * kept query's rows and stashes Other's, when the statement read every row Other's `take` asks.
 */
async function splitLevel(pass: SqlPass, state: SplitState, l: Level): Promise<LevelRead> {
	const p = marked(pass, state);
	const rows = await read(pass, levelSql(pass.b, p, markedLevel(l)));
	const nan = p.nan === undefined ? 0 : 1;
	if (nan > 0) refuseNaN(rows[0]?.at(-1));
	const layout = layoutOf(pass, p, l);
	const decoded = rows.map((raw) => decodeRow(layout, raw.slice(0, raw.length - nan)));
	// Each query's rows, its mark's key and label left out, cut to `take` as its own read is.
	const part = (mark: number, drop: readonly number[]): Decoded[] =>
		decoded
			.filter((d) => Number(d.key[0]) === mark)
			.map((d) => ({ ...d, key: without(d.key, drop), shown: without(d.shown, drop) }))
			.slice(0, l.take ?? Infinity);
	const kept = part(1, [0]);
	const other = part(0, [0, state.index + 1]);
	// Past `take` rows in all, the kept rows may have crowded Other's out: it reads its own.
	const whole = l.take === undefined || rows.length < l.take * 2 || other.length >= l.take;
	if (whole) state.stash.set(levelKey(otherLevel(l, state.index)), { rows: other });
	return { rows: kept };
}

function layoutOf(pass: SqlPass, p: Prepared, l: Level): Layout {
	const grain = pass.query.time?.grain;
	return {
		...(grain === undefined ? {} : { grain }),
		bucket: l.bucket && p.bucket !== undefined,
		keys: p.keys.length,
		labelled: p.keys.map((k) => k.label !== undefined),
		measures: measureLayout(p),
	};
}

/**
 * The reads of a query: under a split, the kept query's levels read Other's with them, Other's
 * levels come from what they stashed, and anything else reads as `sqlReads` does.
 */
export function readsOf(
	base: SqlBase,
	...[query, span, state]: [...Parameters<Store["reads"]>, SplitState | undefined]
): Reads {
	const pass: SqlPass = { ...base, query, span, p: prepare(base.b, query, span) };
	const reads = sqlReads(pass);
	if (state === undefined) return reads;
	if (pass.query === state.main)
		return { ...reads, level: (l) => (splits(l) ? splitLevel(pass, state, l) : reads.level(l)) };
	if (pass.query === state.other)
		return {
			...reads,
			level: (l) => {
				const stashed = state.stash.get(levelKey(l));
				return stashed === undefined ? reads.level(l) : Promise.resolve(stashed);
			},
		};
	return reads;
}
