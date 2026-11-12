import type { Cell, WireQuery } from "../query/types";
import type { Group, Key } from "../result/order";
import type { Span } from "../time/range";
import type { ReadSession } from "../types/source";
import { assertPlan, type PlanContext } from "./assert";
import { type Build, withClause } from "./build";
import {
	type Decoded,
	decodeRow,
	fill,
	labelling,
	perBucketRows,
	rank,
	sortSplit,
	withCalcs,
} from "./shape";
import { sql } from "./sql";
import { type Level, levelSql, type Prepared } from "./statement";
import type { Answer, EngineInput } from "./types";

/** One query being answered: its build, session, request and prepared statement parts. */
export type Pass = {
	b: Build;
	session: ReadSession;
	input: EngineInput;
	ctx: PlanContext;
	query: WireQuery;
	span: Span | undefined;
	p: Prepared;
};

/** Checks the plan for every relation the statement reads, runs it, and decodes its rows. */
async function levelRows(pass: Pass, level: Level): Promise<Decoded[]> {
	const { b, p } = pass;
	const body = levelSql(b, p, level);
	assertPlan(b.plan, pass.input.model, pass.ctx, [...b.relations.keys()]);
	const result = await pass.session.run(b.dialect.compile(sql`${withClause(b)}${body}`));
	const layout = {
		...(pass.query.time?.grain === undefined ? {} : { grain: pass.query.time.grain }),
		bucket: level.bucket && p.bucket !== undefined,
		keys: level.keys ? p.keys.length : 0,
		labelled: level.keys ? p.keys.map((k) => k.label !== undefined) : [],
		measures: p.measures.map((m) => ({ width: m.sql.length, decode: m.decode })),
	};
	return result.rows.map((raw) => decodeRow(layout, raw));
}

async function totalsOf(pass: Pass): Promise<Pick<Answer, "totals">> {
	if (pass.query.total !== true) return {};
	const rows = await levelRows(pass, { bucket: true, keys: false, nonEmpty: true });
	return { totals: perBucketRows(pass.query, rows) };
}

type Ranked = { kept: Group<Cell[]>[]; dropped: boolean; relabel: (key: Key) => Cell[] };

/** Every group over the whole range, ranked and cut to the limit, with each group's label. */
async function ranked(pass: Pass): Promise<Ranked> {
	const { query } = pass;
	const groups =
		(query.dimensions ?? []).length === 0
			? []
			: await levelRows(pass, { bucket: false, keys: true });
	const relabel = labelling(groups);
	const all = rank(
		query,
		groups.map((g) => ({ key: g.key, value: withCalcs(query, g.cells) })),
	);
	const kept = all.slice(0, query.limit ?? all.length);
	return {
		kept,
		dropped: all.length > kept.length,
		relabel,
	};
}

function restriction(pass: Pass, r: Ranked, negate: boolean): Pick<Level, "restrict"> {
	const limited = pass.query.limit !== undefined && (pass.query.dimensions ?? []).length > 0;
	return limited ? { restrict: { keys: r.kept.map((g) => g.key), negate } } : {};
}

async function timeRows(pass: Pass, r: Ranked): Promise<Cell[][]> {
	const { query } = pass;
	const split = await levelRows(pass, { bucket: true, keys: true, ...restriction(pass, r, false) });
	const groups = split.map((d) => ({
		key: [d.bucket, ...d.key],
		value: withCalcs(query, d.cells),
	}));
	const dims = (query.dimensions ?? []).length === 0 ? [[]] : r.kept.map((g) => g.key);
	const ctx = { model: pass.input.model, query, span: pass.span, calendar: pass.input.calendar };
	return fill(ctx, sortSplit(query, groups), dims).map((g) => [
		g.key[0] ?? null,
		...r.relabel(g.key.slice(1)),
		...g.value,
	]);
}

export async function answer(pass: Pass): Promise<Answer> {
	const { query } = pass;
	const totals = await totalsOf(pass);
	if (query.time?.grain === undefined && (query.dimensions ?? []).length === 0) {
		const [only] = await levelRows(pass, { bucket: false, keys: false });
		return { rows: [withCalcs(query, only?.cells ?? [])], ...totals };
	}
	const r = await ranked(pass);
	const other = await otherOf(pass, r);
	const rows = query.time?.grain === undefined ? keptRows(r) : await timeRows(pass, r);
	return { rows, ...other, ...totals };
}

async function otherOf(pass: Pass, r: Ranked): Promise<Pick<Answer, "other">> {
	if (pass.query.other !== true || !r.dropped) return {};
	const level = { bucket: true, keys: false, ...restriction(pass, r, true) };
	return { other: perBucketRows(pass.query, await levelRows(pass, level)) };
}

const keptRows = (r: Ranked): Cell[][] => r.kept.map((g) => [...r.relabel(g.key), ...g.value]);
