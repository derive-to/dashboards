import type { Span } from "../time/range";
import { canonical } from "../value/canonical";
import { prepare } from "./prepare";
import { layoutOf, readCounted } from "./read";
import type { Level, LevelRead, OrderBy, Reads, Split } from "./reader";
import { type Decoded, decodeRow } from "./shape";
import { markedSql } from "./sql-marked";
import type { SqlBase, SqlPass } from "./sql-pass";
import { sqlReads } from "./sql-reads";

/**
 * A segmented query's kept rows and Other's in one statement (`split`): the rows both read,
 * grouped first by whether the folded dimension keeps the row's value (`sql-marked.ts`). So
 * the fact is read once for both, in the period asked and again in the comparison period,
 * and each level of Other is the matching level of the kept query's rows marked 0, the folded
 * key left out.
 */
export type SplitState = Split & {
	/** The kept query's and Other's shapes, whatever period they read (`shapeOf`). */
	shapes: { main: string; other: string };
	/** Other's levels, read by the kept query's, by period and level (`levelKey`). */
	stash: Map<string, LevelRead>;
};

type Query = Split["main"];

/**
 * A query whatever period it reads: without its range and comparison, and without the limit
 * and Other a comparison period's query drops (a split query has neither).
 */
function shapeOf(query: Query): string {
	const { limit: _limit, other: _other, time, ...rest } = query;
	if (time === undefined) return canonical(rest);
	const { range: _range, compare: _compare, ...shape } = time;
	return canonical({ ...rest, time: shape });
}

export const splitState = (split: Split): SplitState => ({
	...split,
	shapes: { main: shapeOf(split.main), other: shapeOf(split.other) },
	stash: new Map(),
});

/** A level of one period as a key: the whole level, in its canonical form. */
const levelKey = (span: Span | undefined, l: Level): string => canonical([span ?? null, l]);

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

const without = <T>(values: readonly T[], drop: readonly number[]): T[] =>
	values.filter((_v, j) => !drop.includes(j));

/**
 * Reads a level of the kept query and Other's matching level in one statement: returns the
 * kept query's rows and stashes Other's, when the statement read every row Other's `take` asks.
 */
async function splitLevel(pass: SqlPass, state: SplitState, l: Level): Promise<LevelRead> {
	const { p, body } = markedSql(pass, state, l);
	const nan = p.nan === undefined ? 0 : 1;
	const rows = await readCounted(pass, body, nan > 0);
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
	if (whole) state.stash.set(levelKey(pass.span, otherLevel(l, state.index)), { rows: other });
	return { rows: kept };
}

/**
 * The reads of a query: under a split, the kept query's levels read Other's with them, in
 * either period, Other's levels come from what they stashed, and anything else reads as
 * `sqlReads` does. Neither narrows its comparison period: the split reads it whole.
 */
export function readsOf(
	base: SqlBase,
	query: Query,
	span: Span | undefined,
	state: SplitState | undefined,
): Reads {
	const pass: SqlPass = { ...base, query, span, p: prepare(base.b, query, span) };
	const reads = sqlReads(pass);
	if (state === undefined) return reads;
	const shape = shapeOf(query);
	if (shape === state.shapes.main)
		return {
			...reads,
			narrows: false,
			level: (l) => (splits(l) ? splitLevel(pass, state, l) : reads.level(l)),
		};
	if (shape === state.shapes.other)
		return {
			...reads,
			narrows: false,
			level: (l) => {
				const stashed = state.stash.get(levelKey(span, l));
				return stashed === undefined ? reads.level(l) : Promise.resolve(stashed);
			},
		};
	return reads;
}
