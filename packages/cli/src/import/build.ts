import type {
	DbSchema,
	DimensionDef,
	MeasureDef,
	Model,
	SourceDef,
} from "@derive-to/dashboards-core";
import type { Proposal } from "../propose";
import { type DraftMeasure, type DraftSource, type Imported, labelsOf } from "./draft";
import { type Catalog, dimensionOf, numericOf } from "./storage";
import { tieToTenant } from "./tenancy";

/** The table a draft reads in the database: by name and schema, or its own sql as described. */
function tableOf(schema: DbSchema, d: DraftSource) {
	if ("sql" in d.relation) return schema.tables.find((t) => t.name === `sql:${d.name}`);
	const { table, schema: within } = d.relation;
	return schema.tables.find(
		(t) =>
			t.name === table && (within === undefined || t.schema === undefined || t.schema === within),
	);
}

function measureOf(catalog: Catalog, source: string, m: DraftMeasure): MeasureDef {
	const meta = labelsOf(m);
	switch (m.agg) {
		case "count":
			return m.distinct === undefined
				? { kind: "count", merge: "sum", ...meta }
				: { kind: "count", distinct: m.distinct, merge: "none", ...meta };
		case "ratio":
			return {
				kind: "ratio",
				numerator: m.numerator,
				denominator: m.denominator,
				merge: "none",
				...meta,
			};
		case "percentile":
			return { kind: "percentile", of: m.of, p: m.p, merge: "none", ...meta };
		case "avg":
			return {
				kind: "avg",
				of: m.of,
				numeric: numericOf(catalog, source, m.of),
				merge: "none",
				...meta,
			};
		case "sum":
		case "min":
		case "max":
			return {
				kind: m.agg,
				of: m.of,
				numeric: numericOf(catalog, source, m.of),
				merge: m.agg,
				...meta,
			};
	}
}

/** Guesses made for want of a connection, one note per source. */
function unsureNote(source: string, unsure: readonly string[]): string[] {
	if (unsure.length === 0) return [];
	return [
		`${source}: with no connection in the config the import cannot see how its columns are stored, so ${[...new Set(unsure)].join(", ")}. Confirm, or run init with a connection for exact storage.`,
	];
}

function sourceOf(d: DraftSource, catalog: Catalog, names: ReadonlySet<string>): SourceDef {
	const measures: Record<string, MeasureDef> = {};
	for (const m of d.measures) measures[m.name] = measureOf(catalog, d.name, m);
	const dimensions: Record<string, DimensionDef> = {};
	for (const dim of d.dimensions) dimensions[dim.name] = dimensionOf(catalog, d.name, dim);
	const times = Object.keys(dimensions).filter((n) => dimensions[n]?.kind === "time");
	const time = d.time !== undefined && times.includes(d.time) ? d.time : times[0];
	const joins = d.joins.filter((j) => names.has(j.to));
	for (const j of d.joins)
		if (!names.has(j.to))
			catalog.notes.push(
				`Not imported: the join ${d.name}.${j.name}, to ${j.to}, which is not imported.`,
			);
	return {
		...d.relation,
		in: "main",
		key: d.key,
		...(time === undefined ? {} : { time }),
		...(joins.length === 0
			? {}
			: {
					joins: Object.fromEntries(
						joins.map((j) => [j.name, { to: j.to, on: j.on, relationship: j.relationship }]),
					),
				}),
		measures,
		dimensions,
	};
}

/**
 * The model an import describes, with exact storage from the database when the config has a
 * connection (`schema`), and tied to the tenant by `--tenant` as `init` ties tables.
 */
export function buildModel(
	imported: Imported,
	schema: DbSchema | undefined,
	tenant: Record<string, string>,
): Proposal {
	const notes = [...imported.notes];
	const names = new Set(imported.sources.map((s) => s.name));
	const sources: Record<string, SourceDef> = {};
	const columns = new Map<string, ReadonlySet<string> | undefined>();
	for (const d of imported.sources) {
		const table = schema === undefined ? undefined : tableOf(schema, d);
		if (schema !== undefined && table === undefined)
			notes.push(
				`${d.name}: the database has no ${"sql" in d.relation ? "result for its sql" : `table ${d.relation.table}`}.`,
			);
		const catalog: Catalog = { table, unsure: [], notes };
		sources[d.name] = sourceOf(d, catalog, names);
		notes.push(...unsureNote(d.name, catalog.unsure));
		columns.set(
			d.name,
			table === undefined ? undefined : new Set(table.columns.map((c) => c.name)),
		);
	}
	const tied = tieToTenant(sources, columns, tenant, notes);
	const model: Model =
		Object.keys(tenant).length === 0
			? { version: 1, sources: tied }
			: { version: 1, tenant: { keys: Object.keys(tenant) }, sources: tied };
	return { model, notes };
}
