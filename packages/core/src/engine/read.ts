import { assertPlan } from "./assert";
import { withClause } from "./build";
import { refuseNaN } from "./nan";
import type { Level, LevelRead } from "./reader";
import { seriesGroups, seriesRows } from "./series";
import { decodeCells, decodeRow, type Layout } from "./shape";
import { type Fragment, sql } from "./sql";
import type { SqlBase, SqlPass } from "./sql-pass";
import { levelSql, type Prepared } from "./statement";

/** Checks the plan for every relation the statement reads, then runs it. */
export async function read(
	pass: SqlBase,
	body: Fragment,
): Promise<readonly (readonly unknown[])[]> {
	const { b } = pass;
	assertPlan(b.plan, pass.input.model, pass.ctx, [...b.relations.keys()]);
	return (await pass.session.run(b.dialect.compile(sql`${withClause(b)}${body}`))).rows;
}

/**
 * Runs a statement whose rows end with a NaN count when `counted` (a window over every group,
 * before any LIMIT), and refuses when a decimal column the measures read holds NaN in any row.
 */
export async function readCounted(
	pass: SqlBase,
	body: Fragment,
	counted: boolean,
): Promise<readonly (readonly unknown[])[]> {
	const rows = await read(pass, body);
	if (counted) refuseNaN(rows[0]?.at(-1));
	return rows;
}

/** How a level's measure columns become cells. */
export const measureLayout = (p: Prepared): Layout["measures"] =>
	p.measures.map((m) => ({ width: m.sql.length, decode: m.decode }));

/** How a level's row becomes cells, its statement written from `p`. */
export function layoutOf(pass: SqlPass, p: Prepared, level: Level): Layout {
	return {
		...(pass.query.time?.grain === undefined ? {} : { grain: pass.query.time.grain }),
		bucket: level.bucket && p.bucket !== undefined,
		keys: level.keys ? p.keys.length : 0,
		labelled: level.keys ? p.keys.map((k) => k.label !== undefined) : [],
		measures: measureLayout(p),
	};
}

/** One level's rows, decoded, and with `totals`, the measures over every group. */
export async function readLevel(pass: SqlPass, level: Level): Promise<LevelRead> {
	const nan = pass.p.nan === undefined ? 0 : 1;
	const rows = await readCounted(pass, levelSql(pass.b, pass.p, level), nan > 0);
	const layout = layoutOf(pass, pass.p, level);
	if (level.series !== undefined) {
		const shape = { p: pass.p, layout, series: level.series, extra: nan };
		const series = seriesRows(shape, rows);
		return { rows: series.map((r) => r.row), groups: seriesGroups(layout, series) };
	}
	return decodeLevel(layout, level, rows, nan);
}

/**
 * A plain level's rows, each ending [totals][NaN count] (`nan` columns: 0 or 1), decoded; with
 * `totals`, the measures over every group, from the first row.
 */
export function decodeLevel(
	layout: Layout,
	level: Level,
	rows: readonly (readonly unknown[])[],
	nan: number,
): LevelRead {
	const width = layout.measures.reduce((sum, m) => sum + m.width, 0);
	// Each row ends [totals][NaN count]: the measures' columns over every group, then the count.
	const extra = (level.totals === true ? width : 0) + nan;
	const decoded = rows.map((raw) => decodeRow(layout, raw.slice(0, raw.length - extra)));
	const [first] = rows;
	if (level.totals !== true || first === undefined) return { rows: decoded };
	const raw = first.slice(first.length - extra, first.length - nan);
	const cells = decodeCells(layout.measures, raw);
	return { rows: decoded, total: { bucket: null, key: [], shown: [], cells, raw } };
}
