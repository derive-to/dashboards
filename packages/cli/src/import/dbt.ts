import { measuresOf } from "./dbt-metrics";
import type { DbtMeasure, DbtModel, Manifest } from "./dbt-schema";
import {
	type DraftDimension,
	type DraftJoin,
	type DraftMeasure,
	type DraftSource,
	IDENT,
	type Imported,
	metaOf,
	percentileOf,
} from "./draft";

const KEYED = new Set(["primary", "unique"]);

const columnOf = (item: { name: string; expr?: string | number | undefined }) =>
	item.expr === undefined ? item.name : String(item.expr);

/** The semantic model's key: its primary entity, else its unique one. */
function keyOf(model: DbtModel): string | undefined {
	const entity =
		model.entities.find((e) => e.type === "primary") ??
		model.entities.find((e) => e.type === "unique");
	return entity === undefined ? undefined : columnOf(entity);
}

/** A percentile measure the model has: continuous, at p50, p75, p90, p95 or p99. */
function percentile(m: DbtMeasure, column: string): DraftMeasure | string {
	const fraction = m.agg_params?.percentile;
	const p = fraction === undefined ? undefined : percentileOf(fraction);
	if (p === undefined || m.agg_params?.use_discrete_percentile === true)
		return "a percentile the model does not have (it has continuous p50, p75, p90, p95, p99)";
	return { ...metaOf(m.name, m.label, m.description), agg: "percentile", of: column, p };
}

function aggregate(m: DbtMeasure, column: string): DraftMeasure | string {
	const meta = metaOf(m.name, m.label, m.description);
	switch (m.agg) {
		case "count_distinct":
			return { ...meta, agg: "count", distinct: column };
		case "sum":
		case "min":
		case "max":
			return { ...meta, agg: m.agg, of: column };
		case "average":
			return { ...meta, agg: "avg", of: column };
		case "median":
			return { ...meta, agg: "percentile", of: column, p: 50 };
		case "percentile":
			return percentile(m, column);
		default:
			return `an aggregation (${m.agg}) the model does not have`;
	}
}

/** A dbt measure as a draft one, or why it is not imported. */
function measureOf(m: DbtMeasure, key: string): DraftMeasure | string {
	if (m.non_additive_dimension !== undefined)
		return "a semi-additive measure (non_additive_dimension), which the model cannot express";
	const column = columnOf(m);
	const one = column === "1";
	if ((m.agg === "sum" && one) || (m.agg === "count" && (one || column === key)))
		return { ...metaOf(m.name, m.label, m.description), agg: "count" };
	if (m.agg === "count") return `a count of ${column}, which counts only rows where it is set`;
	if (!IDENT.test(column))
		return `a SQL expression (${column}); add it as a column of the source's sql`;
	return aggregate(m, column);
}

function dimensionsOf(model: DbtModel, notes: string[]): DraftDimension[] {
	return model.dimensions.flatMap((d): DraftDimension[] => {
		const column = columnOf(d);
		const type = d.type === "time" ? "time" : d.type === "categorical" ? "string" : undefined;
		if (type === undefined || !IDENT.test(column)) {
			notes.push(
				`Not imported: ${model.name}.${d.name}, ${type === undefined ? `a ${d.type} dimension` : `a SQL expression (${column})`}; add it by hand.`,
			);
			return [];
		}
		return [{ ...metaOf(d.name, d.label, d.description), type, column }];
	});
}

/** Each foreign (or unique) entity that is another semantic model's primary entity, as a join to it. */
function joinsOf(model: DbtModel, models: readonly DbtModel[], notes: string[]): DraftJoin[] {
	const own = model.entities.find((e) => e.type === "primary")?.name;
	return model.entities.flatMap((e): DraftJoin[] => {
		if (e.name === own || e.type === "natural" || e.type === "primary") return [];
		const target = models.find(
			(m) => m !== model && m.entities.some((t) => t.name === e.name && KEYED.has(t.type)),
		);
		const foreign = target?.entities.find((t) => t.name === e.name && KEYED.has(t.type));
		if (target === undefined || foreign === undefined) {
			if (e.type === "foreign")
				notes.push(
					`Not imported: the entity ${model.name}.${e.name}, which no semantic model has as its primary entity.`,
				);
			return [];
		}
		const relationship = e.type === "unique" ? "one_to_one" : "many_to_one";
		return [
			{ name: e.name, to: target.name, on: [[columnOf(e), columnOf(foreign)]], relationship },
		];
	});
}

/** Each measure of the manifest, as a draft or the reason it is not imported, by name. */
function measuresByName(models: readonly DbtModel[], notes: string[]) {
	const read = new Map<string, { source: string; draft: DraftMeasure | undefined }>();
	for (const model of models) {
		const key = keyOf(model) ?? "";
		for (const m of model.measures) {
			const draft = measureOf(m, key);
			if (typeof draft === "string")
				notes.push(`Not imported: the measure ${model.name}.${m.name}, ${draft}.`);
			if (
				m.agg_time_dimension !== undefined &&
				m.agg_time_dimension !== model.defaults?.agg_time_dimension
			)
				notes.push(
					`${model.name}.${m.name} is read by ${m.agg_time_dimension} in dbt; the model reads every measure of a source by one time dimension (pick it in a query).`,
				);
			read.set(m.name, {
				source: model.name,
				draft: typeof draft === "string" ? undefined : draft,
			});
		}
	}
	return read;
}

/**
 * dbt's semantic layer as drafts: a source per semantic model with a primary entity, its
 * dimensions, joins from its foreign entities, its measures named by the simple metrics that
 * read them, and ratio metrics of one semantic model as ratio measures. Everything else is named.
 */
export function importDbt(manifest: Manifest): Imported {
	const notes: string[] = [];
	const models = manifest.semantic_models.filter((model) => {
		const key = keyOf(model);
		const ok = key !== undefined && IDENT.test(key);
		if (!ok)
			notes.push(
				`Not imported: ${model.name}, which has no primary or unique entity on one column.`,
			);
		return ok;
	});
	const measures = measuresOf(manifest.metrics, measuresByName(models, notes), notes);
	const sources = models.map((model): DraftSource => {
		const time = model.defaults?.agg_time_dimension;
		const { alias, schema_name } = model.node_relation;
		return {
			name: model.name,
			relation:
				schema_name === undefined ? { table: alias } : { table: alias, schema: schema_name },
			key: [keyOf(model) ?? ""],
			...(time === undefined ? {} : { time }),
			measures: measures.get(model.name) ?? [],
			dimensions: dimensionsOf(model, notes),
			joins: joinsOf(model, models, notes),
		};
	});
	for (const saved of manifest.saved_queries)
		notes.push(`Not imported: the saved query ${saved.name}; build it as a dashboard tile.`);
	return { sources, notes };
}
