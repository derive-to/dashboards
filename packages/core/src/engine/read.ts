import type { WireQuery } from "../query/types";
import type { Span } from "../time/range";
import type { ReadSession } from "../types/source";
import { assertPlan, type PlanContext } from "./assert";
import { type Build, withClause } from "./build";
import { type Decoded, decodeRow, type Layout } from "./shape";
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

/** One level's rows, decoded. */
export async function levelRows(pass: Pass, level: Level): Promise<Decoded[]> {
	const { p } = pass;
	const rows = await read(pass, levelSql(pass.b, p, level));
	const layout = {
		...(pass.query.time?.grain === undefined ? {} : { grain: pass.query.time.grain }),
		bucket: level.bucket && p.bucket !== undefined,
		keys: level.keys ? p.keys.length : 0,
		labelled: level.keys ? p.keys.map((k) => k.label !== undefined) : [],
		measures: measureLayout(p),
	};
	return rows.map((raw) => decodeRow(layout, raw));
}
