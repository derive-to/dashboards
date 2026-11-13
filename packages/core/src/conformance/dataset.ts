import type { Model, TimeStorage } from "../model/types";
import { exprLinearTerms } from "../model/validate/expr";
import type { DataRow } from "../oracle/data";
import { Temporal } from "../time/temporal";
import type { Primitive } from "../types/primitives";
import { deriveModel } from "./dataset-model";
import { DERIVE_ROWS } from "./dataset-rows";

/** A model's rows by table name, as a host's store holds them: what a custom source reads. */
export function tablesOf(
	model: Model,
	data: Readonly<Record<string, readonly DataRow[]>>,
): Record<string, readonly DataRow[]> {
	return Object.fromEntries(
		Object.entries(model.sources).map(([name, source]): [string, readonly DataRow[]] => [
			source.table ?? name,
			data[name] ?? [],
		]),
	);
}

function storageType(storage: TimeStorage): string {
	if (storage === "timestamptz" || storage === "date") return storage;
	if (storage === "epoch_ms" || storage === "epoch_s") return "double precision";
	if (typeof storage === "object" && "timestamp" in storage) return "timestamp";
	return "text";
}

function valueType(value: Primitive): string {
	if (typeof value === "number") return Number.isInteger(value) ? "bigint" : "double precision";
	return typeof value === "boolean" ? "boolean" : "text";
}

/** Each column's type: declared time storage and exact measures first, then the values' own. */
function columnTypes(model: Model, source: string, rows: readonly DataRow[]): Map<string, string> {
	const def = model.sources[source];
	const types = new Map<string, string>([
		...Object.values(def?.dimensions ?? {}).flatMap((d) =>
			d.kind === "time" ? [[d.column, storageType(d.storage)] as const] : [],
		),
		...Object.values(def?.measures ?? {}).flatMap((m) =>
			"numeric" in m && m.numeric !== "float"
				? exprLinearTerms(m.of).map((t) => [t.column, "numeric"] as const)
				: [],
		),
	]);
	const cells = rows.flatMap((row) => Object.entries(row));
	for (const [column, value] of cells)
		if (!types.has(column) && value !== null) types.set(column, valueType(value));
	for (const [column] of cells) if (!types.has(column)) types.set(column, "text");
	return types;
}

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

function literal(value: Primitive): string {
	if (value === null) return "NULL";
	if (typeof value === "number" || typeof value === "boolean") return String(value);
	return `'${value.replaceAll("'", "''")}'`;
}

/** Postgres DDL and INSERTs that hold a model's rows: one table per source, columns typed. */
export function datasetSql(
	model: Model,
	data: Readonly<Record<string, readonly DataRow[]>>,
): string {
	return Object.entries(model.sources)
		.flatMap(([name, source]) => {
			const rows = data[name] ?? [];
			const columns = [...columnTypes(model, name, rows).entries()];
			const table = quoted(source.table ?? name);
			const create = `CREATE TABLE ${table} (${columns.map(([c, t]) => `${quoted(c)} ${t}`).join(", ")});`;
			const names = columns.map(([c]) => quoted(c)).join(", ");
			const inserts = rows.map(
				(row) =>
					`INSERT INTO ${table} (${names}) VALUES (${columns.map(([c]) => literal(row[c] ?? null)).join(", ")});`,
			);
			return [create, ...inserts];
		})
		.join("\n");
}

/** The conformance kit's dataset: Derive's own schema in two workspaces, as rows and as SQL. */
export const DATASET = {
	model: deriveModel,
	/** Rows by source name, as the oracle reads them. */
	rows: DERIVE_ROWS,
	/** Rows by table name, as a host's store holds them. */
	tables: tablesOf(deriveModel, DERIVE_ROWS),
	/** Postgres DDL and INSERTs for the same rows. */
	sql: datasetSql(deriveModel, DERIVE_ROWS),
	/** The request's now every case is asked at. */
	now: Temporal.Instant.from("2026-11-11T00:00:00Z"),
} as const;
