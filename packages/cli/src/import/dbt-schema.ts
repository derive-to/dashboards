import { z } from "zod";

/**
 * The parts of dbt's `target/semantic_manifest.json` (MetricFlow's compiled semantic layer) the
 * import reads. Keys it does not read are ignored, so a newer manifest still parses.
 */

/** Optional, with dbt's nulls read as absent. */
const opt = <T extends z.ZodType>(type: T) => type.nullish().transform((v) => v ?? undefined);

const text = opt(z.string());

const Entity = z.object({ name: z.string(), type: z.string(), expr: text });

const Measure = z.object({
	name: z.string(),
	agg: z.string(),
	expr: opt(z.union([z.string(), z.number()])),
	agg_params: opt(
		z.object({ percentile: opt(z.number()), use_discrete_percentile: opt(z.boolean()) }),
	),
	non_additive_dimension: opt(z.unknown()),
	agg_time_dimension: text,
	label: text,
	description: text,
});

const Dimension = z.object({
	name: z.string(),
	type: z.string(),
	expr: text,
	label: text,
	description: text,
});

const SemanticModel = z.object({
	name: z.string(),
	node_relation: z.object({ alias: z.string(), schema_name: text }),
	defaults: opt(z.object({ agg_time_dimension: text })),
	entities: z.array(Entity).default([]),
	measures: z.array(Measure).default([]),
	dimensions: z.array(Dimension).default([]),
});

/** A metric's input: a name, with a filter of its own. */
const Input = z.union([
	z.string().transform((name) => ({ name, filter: undefined })),
	z.object({ name: z.string(), filter: z.unknown().optional() }),
]);

const Metric = z.object({
	name: z.string(),
	type: z.string(),
	label: text,
	description: text,
	filter: z.unknown().optional(),
	type_params: z
		.object({ measure: opt(Input), numerator: opt(Input), denominator: opt(Input) })
		.default({ measure: undefined, numerator: undefined, denominator: undefined }),
});

export const ManifestSchema = z.object({
	semantic_models: z.array(SemanticModel),
	metrics: z.array(Metric).default([]),
	saved_queries: z.array(z.object({ name: z.string() })).default([]),
});

export type Manifest = z.infer<typeof ManifestSchema>;
export type DbtModel = Manifest["semantic_models"][number];
export type DbtMeasure = DbtModel["measures"][number];
export type DbtMetric = Manifest["metrics"][number];
export type DbtInput = z.infer<typeof Input>;

const WhereFilters = z.object({ where_filters: z.array(z.unknown()) });

/** Whether a manifest filter says anything: null, or no where filters, is none. */
export function filtered(filter: unknown): boolean {
	if (filter === null || filter === undefined) return false;
	const parsed = WhereFilters.safeParse(filter);
	return !parsed.success || parsed.data.where_filters.length > 0;
}
