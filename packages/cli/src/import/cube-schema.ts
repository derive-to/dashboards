import { z } from "zod";

/**
 * The parts of a Cube YAML data model file the import reads (`cubes:` and `views:`). Keys it
 * does not read are ignored.
 */

const opt = <T extends z.ZodType>(type: T) => type.nullish().transform((v) => v ?? undefined);
const text = opt(z.string());
/** A member's sql, which YAML may read as a number (`sql: 1`). */
const sql = opt(z.union([z.string(), z.number().transform(String)]));
const named = z.object({ name: z.string() });

const Measure = z.object({
	name: z.string(),
	type: z.string(),
	sql,
	title: text,
	description: text,
	filters: z.array(z.unknown()).default([]),
	rolling_window: opt(z.unknown()),
});

const Dimension = z.object({
	name: z.string(),
	type: z.string(),
	sql,
	title: text,
	description: text,
	primary_key: opt(z.boolean()),
	case: opt(z.unknown()),
	sub_query: opt(z.boolean()),
});

const Join = z.object({ name: z.string(), sql: z.string(), relationship: z.string() });

const CubeSchema = z.object({
	name: z.string(),
	sql_table: text,
	sql: text,
	extends: text,
	measures: z.array(Measure).default([]),
	dimensions: z.array(Dimension).default([]),
	joins: z.array(Join).default([]),
	segments: z.array(named).default([]),
	pre_aggregations: z.array(named).default([]),
});

export const CubeFileSchema = z.object({
	cubes: z.array(CubeSchema).default([]),
	views: z.array(named).default([]),
});

export type CubeFile = z.infer<typeof CubeFileSchema>;
export type Cube = CubeFile["cubes"][number];
export type CubeMeasure = Cube["measures"][number];
export type CubeDimension = Cube["dimensions"][number];
export type CubeJoin = Cube["joins"][number];
