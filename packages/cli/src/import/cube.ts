import type { Cube, CubeDimension, CubeFile, CubeMeasure } from "./cube-schema";
import { columnIn, joinOn, type MemberColumn, RELATIONSHIPS } from "./cube-sql";
import {
	type DraftDimension,
	type DraftJoin,
	type DraftMeasure,
	type DraftSource,
	type Imported,
	metaOf,
} from "./draft";

const DIMENSION_TYPES = new Set(["string", "number", "boolean", "time"]);

/** What a cube reads: its `sql_table` (schema.table), or its own `sql` when that has no templating. */
function relationOf(cube: Cube): DraftSource["relation"] | string {
	if (cube.sql_table !== undefined) {
		if (cube.sql_table.includes("{")) return "its sql_table is templated";
		const parts = cube.sql_table.replaceAll('"', "").split(".");
		const table = parts.at(-1) ?? "";
		const schema = parts.at(-2);
		return schema === undefined ? { table } : { table, schema };
	}
	if (cube.sql === undefined) return "it has neither sql_table nor sql";
	return cube.sql.includes("{") ? "its sql is templated" : { sql: cube.sql.trim() };
}

function dimensionOf(cube: Cube, d: CubeDimension): DraftDimension | string {
	if (d.case !== undefined) return "a case dimension; add it as an expression";
	if (d.sub_query === true) return "a subquery dimension; add it to the source's sql";
	if (!DIMENSION_TYPES.has(d.type)) return `a ${d.type} dimension, which the model does not have`;
	const column = columnIn(d.sql ?? d.name, cube.name);
	if (column === undefined)
		return `a SQL expression (${d.sql ?? ""}); add it as a column of the source's sql`;
	const type = d.type === "time" || d.type === "number" || d.type === "boolean" ? d.type : "string";
	return { ...metaOf(d.name, d.title, d.description), type, column };
}

type Meta = ReturnType<typeof metaOf>;

/** Cube's aggregates of one column, as the model's. */
const OF_COLUMN: Record<string, (meta: Meta, column: string) => DraftMeasure> = {
	count_distinct: (meta, column) => ({ ...meta, agg: "count", distinct: column }),
	count_distinct_approx: (meta, column) => ({ ...meta, agg: "count", distinct: column }),
	sum: (meta, column) => ({ ...meta, agg: "sum", of: column }),
	avg: (meta, column) => ({ ...meta, agg: "avg", of: column }),
	min: (meta, column) => ({ ...meta, agg: "min", of: column }),
	max: (meta, column) => ({ ...meta, agg: "max", of: column }),
};

/** Why a measure cannot be imported whatever it reads, if it cannot. */
function refused(m: CubeMeasure): string | undefined {
	if (m.filters.length > 0) return "a measure with filters; add it with a where filter";
	if (m.rolling_window !== undefined) return "a rolling window, which the model cannot express";
	if (m.type === "number")
		return "a calculated measure (type number); add it as a formula on a tile";
	return undefined;
}

function measureOf(cube: Cube, m: CubeMeasure, key: readonly string[]): DraftMeasure | string {
	const reason = refused(m);
	if (reason !== undefined) return reason;
	const meta = metaOf(m.name, m.title, m.description);
	const column = columnIn(m.sql ?? "", cube.name);
	if (m.type === "count")
		return m.sql === undefined || (key.length === 1 && column === key[0])
			? { ...meta, agg: "count" }
			: `a count of ${m.sql}, which counts only rows where it is set`;
	const make = OF_COLUMN[m.type];
	if (make === undefined) return `a ${m.type} measure the model does not have`;
	return column === undefined
		? `a SQL expression (${m.sql ?? ""}); add it as a column of the source's sql`
		: make(meta, column);
}

/** Every part of a cube the model has no place for, named. */
function leftOut(cube: Cube, notes: string[]) {
	if (cube.extends !== undefined)
		notes.push(`${cube.name} extends ${cube.extends}; only its own members are imported.`);
	for (const s of cube.segments)
		notes.push(
			`Not imported: the segment ${cube.name}.${s.name}; add it under segments as a filter.`,
		);
	for (const p of cube.pre_aggregations)
		notes.push(
			`Not imported: the pre-aggregation ${cube.name}.${p.name}; the result cache and your indexes serve its reads.`,
		);
}

function draftOf(cube: Cube, notes: string[]): DraftSource | undefined {
	const relation = relationOf(cube);
	if (typeof relation === "string") {
		notes.push(`Not imported: ${cube.name}, since ${relation}.`);
		return undefined;
	}
	const read = cube.dimensions.map((d) => ({ d, draft: dimensionOf(cube, d) }));
	const key = read.flatMap(({ d, draft }) =>
		d.primary_key === true && typeof draft !== "string" ? [draft.column] : [],
	);
	if (key.length === 0) {
		notes.push(`Not imported: ${cube.name}, which has no primary_key dimension on a column.`);
		return undefined;
	}
	const dimensions = read.flatMap(({ d, draft }) => {
		if (typeof draft !== "string") return [draft];
		notes.push(`Not imported: ${cube.name}.${d.name}, ${draft}.`);
		return [];
	});
	const measures = cube.measures.flatMap((m) => {
		const draft = measureOf(cube, m, key);
		if (typeof draft !== "string") return [draft];
		notes.push(`Not imported: the measure ${cube.name}.${m.name}, ${draft}.`);
		return [];
	});
	leftOut(cube, notes);
	const time = dimensions.find((d) => d.type === "time")?.name;
	return {
		name: cube.name,
		relation,
		key,
		...(time === undefined ? {} : { time }),
		measures,
		dimensions,
		joins: [],
	};
}

function joinsOf(cube: Cube, member: MemberColumn, notes: string[]): DraftJoin[] {
	return cube.joins.flatMap((j): DraftJoin[] => {
		const relationship = RELATIONSHIPS[j.relationship];
		const on = joinOn(j, cube.name, member);
		if (relationship !== undefined && on !== undefined)
			return [{ name: j.name, to: j.name, on, relationship }];
		notes.push(
			`Not imported: the join ${cube.name}.${j.name}, ${relationship === undefined ? `a ${j.relationship} join (the model joins to one row)` : `on a condition other than equal columns (${j.sql})`}.`,
		);
		return [];
	});
}

/**
 * Cube's data model as drafts: a source per cube with a primary key, read from its sql_table or
 * its own sql; its plain-column dimensions and aggregate measures; joins to one row on equal
 * columns. Views, segments, pre-aggregations and calculated members are named, not imported.
 */
export function importCube(files: readonly CubeFile[], notes: string[]): Imported {
	const cubes = files.flatMap((f) => f.cubes);
	for (const view of files.flatMap((f) => f.views))
		notes.push(
			`Not imported: the view ${view.name}; a dashboard reads sources and their joins directly.`,
		);
	const drafts = cubes.flatMap((cube) => {
		const draft = draftOf(cube, notes);
		return draft === undefined ? [] : [{ cube, draft }];
	});
	const member: MemberColumn = (cube, name) =>
		drafts.find((d) => d.cube.name === cube)?.draft.dimensions.find((d) => d.name === name)?.column;
	const sources = drafts.map(({ cube, draft }) => ({
		...draft,
		joins: joinsOf(cube, member, notes),
	}));
	return { sources, notes };
}
