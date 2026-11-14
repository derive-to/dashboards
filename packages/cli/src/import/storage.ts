import type { DbSchema, DimensionDef, Numeric, TimeStorage } from "@derive-to/dashboards-core";
import { type DraftDimension, labelsOf } from "./draft";

type Table = DbSchema["tables"][number];
type Column = Table["columns"][number];

/**
 * What the database says about one source's columns, or nothing when the import runs without
 * a connection. Every guess made for want of it is named in `unsure`, for one note per source.
 */
export type Catalog = { table: Table | undefined; unsure: string[]; notes: string[] };

function columnOf(catalog: Catalog, name: string): Column | undefined {
	return catalog.table?.columns.find((c) => c.name === name);
}

/** The column, or a note that the table lacks it (check names it too). */
function known(catalog: Catalog, source: string, name: string): Column | undefined {
	const column = columnOf(catalog, name);
	if (catalog.table !== undefined && column === undefined)
		catalog.notes.push(`${source}: the database has no column "${name}" in ${catalog.table.name}.`);
	return column;
}

/** A column read as a float though it is neither float nor exact as declared: why, and the fix. */
function inexact(table: Table, column: Column, source: string): string {
	const fix =
		table.kind === "query"
			? 'cast it in the source\'s sql (::numeric(p, s)) and set numeric: { scale, stored: "decimal" }'
			: "declare the column numeric(p, s)";
	const why = column.type === "numeric" ? " with no declared precision" : "";
	return `${source}.${column.name} is ${column.type}${why}, so it is read as a float. Confirm, or ${fix} for exact sums.`;
}

/** How an aggregated column is stored: exact for numeric(p, s) and integers, else float. */
export function numericOf(catalog: Catalog, source: string, name: string): Numeric {
	if (catalog.table === undefined) {
		catalog.unsure.push(`${name} is read as a float`);
		return "float";
	}
	const column = known(catalog, source, name);
	if (column === undefined) return "float";
	if (column.type === "numeric" && column.precision !== undefined)
		return { scale: column.scale ?? 0, stored: "decimal" };
	if (column.type === "integer" || column.type === "bigint")
		return { scale: 0, stored: "minor_units" };
	if (column.type !== "float") catalog.notes.push(inexact(catalog.table, column, source));
	return "float";
}

function timeStorage(catalog: Catalog, source: string, name: string): TimeStorage {
	if (catalog.table === undefined) {
		catalog.unsure.push(`${name} is read as timestamptz`);
		return "timestamptz";
	}
	const column = known(catalog, source, name);
	if (column === undefined) return "timestamptz";
	if (column.type === "timestamptz" || column.type === "date") return column.type;
	if (column.type === "timestamp") {
		catalog.notes.push(
			`${source}.${name} has no time zone; it is read as UTC. Confirm the zone it was written in.`,
		);
		return { timestamp: { zone: "UTC", ambiguous: "earlier", nonexistent: "shift_forward" } };
	}
	catalog.notes.push(
		`${source}.${name} is ${column.type}; it is read as timestamptz. Give it the storage it has (epoch_ms, text_parseable, ...).`,
	);
	return "timestamptz";
}

const NUMBERS = new Set(["integer", "bigint", "numeric", "float"]);

/** The kind the column holds, over the kind the other layer declared, when the database says. */
function kindOf(column: Column | undefined, declared: DraftDimension["type"]) {
	if (column === undefined) return declared;
	if (column.type === "boolean") return "boolean";
	if (NUMBERS.has(column.type)) return "number";
	return column.type === "text" ? "string" : declared;
}

export function dimensionOf(catalog: Catalog, source: string, d: DraftDimension): DimensionDef {
	const meta = labelsOf(d);
	if (d.type === "time")
		return {
			kind: "time",
			column: d.column,
			storage: timeStorage(catalog, source, d.column),
			...meta,
		};
	const column = known(catalog, source, d.column);
	const kind = kindOf(column, d.type);
	if (kind === "number" || kind === "boolean") return { kind, column: d.column, ...meta };
	const collation = column?.collation === "citext" ? "ci" : "binary";
	return { kind: "string", column: d.column, collation, ...meta };
}
