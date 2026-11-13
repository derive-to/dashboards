import { EngineError } from "../error/refusal";
import type { WireQuery } from "../query/types";
import type { Span } from "../time/range";
import type { ReadSession } from "../types/source";
import { assertPlan, type PlanContext } from "./assert";
import { type Build, withClause } from "./build";
import { type Decoded, decodeCells, decodeRow, type Layout } from "./shape";
import { type Fragment, sql } from "./sql";
import { type Level, levelSql, type Prepared } from "./statement";
import type { EngineInput } from "./types";

/** One query being answered: its build, session, request and prepared statement parts. */
export type Pass = {
	b: Build;
	session: ReadSession;
	input: EngineInput;
	ctx: PlanContext;
	query: WireQuery;
	span: Span | undefined;
	p: Prepared;
	/** The comparison period's pass, when a calc reads it. */
	previous?: Pass;
	/** The pass whose rows totals and `total` refs read, when not this one: the uncut query's. */
	whole?: Pass;
};

/** Checks the plan for every relation the statement reads, then runs it. */
export async function read(pass: Pass, body: Fragment): Promise<readonly (readonly unknown[])[]> {
	const { b } = pass;
	assertPlan(b.plan, pass.input.model, pass.ctx, [...b.relations.keys()]);
	return (await pass.session.run(b.dialect.compile(sql`${withClause(b)}${body}`))).rows;
}

/** How a level's measure columns become cells. */
export const measureLayout = (p: Prepared): Layout["measures"] =>
	p.measures.map((m) => ({ width: m.sql.length, decode: m.decode }));

/**
 * Refuses when a decimal column the measures read holds NaN in any row the level aggregates,
 * whichever group it falls in: the count is a window over every group, before any LIMIT.
 */
export function refuseNaN(count: unknown): void {
	if (Number(count ?? 0) > 0) {
		throw new EngineError(
			"NUMERIC_STORAGE",
			"A decimal column this query reads holds NaN, which is not an exact number.",
		);
	}
}

function layoutOf(pass: Pass, level: Level): Layout {
	const { p } = pass;
	return {
		...(pass.query.time?.grain === undefined ? {} : { grain: pass.query.time.grain }),
		bucket: level.bucket && p.bucket !== undefined,
		keys: level.keys ? p.keys.length : 0,
		labelled: level.keys ? p.keys.map((k) => k.label !== undefined) : [],
		measures: measureLayout(p),
	};
}

/** One level's rows, decoded, and with `totals`, the measures over every group. */
export async function readLevel(
	pass: Pass,
	level: Level,
): Promise<{ rows: Decoded[]; total?: Decoded }> {
	const rows = await read(pass, levelSql(pass.b, pass.p, level));
	const layout = layoutOf(pass, level);
	const width = layout.measures.reduce((sum, m) => sum + m.width, 0);
	// Each row ends [totals][NaN count]: the measures' columns over every group, then the count.
	const nan = pass.p.nan === undefined ? 0 : 1;
	const extra = (level.totals === true ? width : 0) + nan;
	if (nan > 0) refuseNaN(rows[0]?.at(-1));
	const decoded = rows.map((raw) => decodeRow(layout, raw.slice(0, raw.length - extra)));
	const [first] = rows;
	if (level.totals !== true || first === undefined) return { rows: decoded };
	const raw = first.slice(first.length - extra, first.length - nan);
	const cells = decodeCells(layout.measures, raw);
	return { rows: decoded, total: { bucket: null, key: [], shown: [], cells, raw } };
}

/** One level's rows, decoded. */
export async function levelRows(pass: Pass, level: Level): Promise<Decoded[]> {
	return (await readLevel(pass, level)).rows;
}
