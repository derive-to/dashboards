import type { Issue } from "../../types/primitives";
import type { ColumnType, DbSchema } from "../../types/source";
import { dimensionColumns, measureColumns } from "../reads";
import type { DimensionDef, MeasureDef, Model, SourceDef, TimeStorage } from "../types";
import { exprLinearTerms } from "../validate/expr";
import { policyColumnsOf } from "./columns";

type Table = DbSchema["tables"][number];
type Column = Table["columns"][number];
type Path = readonly (string | number)[];
type CatalogCode =
	| "TABLE_NOT_FOUND"
	| "COLUMN_NOT_FOUND"
	| "KEY_NOT_UNIQUE"
	| "JOIN_KEY_NOT_UNIQUE"
	| "COLUMN_TYPE_MISMATCH"
	| "COLLATION_MISMATCH"
	| "SQL_NOT_RUNNABLE";

const issue = (code: CatalogCode, path: Path, message: string): Issue => ({ code, path, message });

/** The name a source's own sql is described under in a schema: `describeQueries` adds it. */
export const queryTableName = (source: string) => `sql:${source}`;

function tableOf(schema: DbSchema, name: string, def: SourceDef): Table | undefined {
	const wanted = def.sql === undefined ? (def.table ?? name) : queryTableName(name);
	const namespace = def.schema ?? schema.defaultSchema;
	return schema.tables.find(
		(t) =>
			t.name === wanted &&
			(namespace === undefined || t.schema === undefined || t.schema === namespace),
	);
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
	a.length === b.length && a.every((c) => b.includes(c));

/** A key the host vouches for: an unproven view's, or a query's, which holds no constraint. */
const takenOnWord = (def: SourceDef) => def.unproven === true || def.sql !== undefined;

/** A unique key the database enforces on exactly these columns, partial keys aside. */
function isUnique(table: Table, columns: readonly string[]): boolean {
	return table.keys.some((k) => k.where === undefined && sameSet(k.columns, columns));
}

const TIME_TYPES: Record<string, readonly ColumnType[]> = {
	timestamptz: ["timestamptz"],
	date: ["date"],
	epoch_ms: ["integer", "bigint", "numeric", "float"],
	epoch_s: ["integer", "bigint", "numeric", "float"],
	text_parseable: ["text"],
};

function timeTypes(storage: TimeStorage): readonly ColumnType[] {
	if (typeof storage === "string") return TIME_TYPES[storage] ?? [];
	return "timestamp" in storage ? ["timestamp"] : ["text"];
}

/** What a number dimension compares in the column's own type, so an index on it answers. */
const NUMBER_TYPES: Readonly<Partial<Record<ColumnType, true>>> = {
	integer: true,
	bigint: true,
	numeric: true,
	float: true,
};

function numberType(dim: Extract<DimensionDef, { kind: "number" }>, column: Column, path: Path) {
	if (NUMBER_TYPES[column.type] === true && (dim.storage === undefined || column.type !== "float"))
		return [];
	const expected =
		dim.storage === "decimal" ? "integer, bigint or numeric" : "integer, bigint, numeric or float";
	return [
		issue(
			"COLUMN_TYPE_MISMATCH",
			path,
			`"${column.name}" is ${column.type}; a number dimension reads ${expected}. Cast it in the source's sql, or make it a string dimension.`,
		),
	];
}

function dimensionType(dim: DimensionDef, column: Column, path: Path): Issue[] {
	if (dim.kind === "time" && !timeTypes(dim.storage).includes(column.type))
		return [
			issue(
				"COLUMN_TYPE_MISMATCH",
				path,
				timeTypes(dim.storage).length === 0
					? `${JSON.stringify(dim.storage)} is not a time storage.`
					: `"${column.name}" is ${column.type}; time storage ${JSON.stringify(dim.storage)} reads ${timeTypes(dim.storage).join(" or ")}.`,
			),
		];
	if (dim.kind === "number") return numberType(dim, column, path);
	if (dim.kind === "string" && dim.collation === "binary" && column.collation === "citext")
		return [
			issue(
				"COLLATION_MISMATCH",
				path,
				`"${column.name}" compares without case; declare the dimension's collation "ci".`,
			),
		];
	return [];
}

const declaredNumeric = (c: Column) =>
	c.type === "numeric" && c.precision !== undefined && c.precision >= 1 && c.precision <= 38;

/**
 * A declared numeric at the measure's scale. A source's own sql is described by its result's
 * types, which carry no precision or scale (a cast to numeric(18, 2) reads as numeric), so
 * there the scale is taken on the author's word, as its key is.
 */
const exactAt = (column: Column, scale: number, fromQuery: boolean) =>
	(declaredNumeric(column) && column.scale === scale) ||
	(fromQuery && column.type === "numeric" && column.precision === undefined);

/** Whether a column holds an exact operand as the measure says it is stored; the reason when not. */
function storageProblem(
	column: Column,
	stored: "decimal" | "minor_units",
	scale: number,
	fromQuery: boolean,
): string | undefined {
	if (stored === "minor_units")
		return column.type === "integer" || column.type === "bigint"
			? undefined
			: `"${column.name}" is ${column.type}; minor units are stored as integers.`;
	if (exactAt(column, scale, fromQuery)) return undefined;
	const declared =
		column.precision === undefined ? "" : `(${column.precision}, ${column.scale ?? 0})`;
	return `"${column.name}" is ${column.type}${declared}; this measure reads numeric with a declared precision and scale ${scale}.`;
}

/** An exact measure's columns hold what it says: declared numeric(p, s) at its scale, or integers. */
function measureType(
	def: MeasureDef,
	columns: (name: string) => Column | undefined,
	path: Path,
	fromQuery: boolean,
): Issue[] {
	if (!("numeric" in def) || def.numeric === "float") return [];
	const { stored, scale } = def.numeric;
	return exprLinearTerms(def.of).flatMap((term) => {
		const column = columns(term.column);
		const problem =
			column === undefined ? undefined : storageProblem(column, stored, scale, fromQuery);
		return problem === undefined ? [] : [issue("COLUMN_TYPE_MISMATCH", path, problem)];
	});
}

/** Each join's foreign columns are a unique key of the target, so a join can never multiply fact rows. */
function joinIssues(model: Model, schema: DbSchema, def: SourceDef, path: Path): Issue[] {
	return Object.entries(def.joins ?? {}).flatMap(([name, join]) => {
		const target = model.sources[join.to];
		const table = target === undefined ? undefined : tableOf(schema, join.to, target);
		if (
			table === undefined ||
			target === undefined ||
			join.relationship === "one_to_many" ||
			takenOnWord(target)
		)
			return [];
		const foreign = join.on.map(([, f]) => f);
		const missing = foreign.find((f) => !table.columns.some((c) => c.name === f));
		if (missing !== undefined)
			return [
				issue(
					"COLUMN_NOT_FOUND",
					[...path, "joins", name],
					`"${join.to}" has no column "${missing}".`,
				),
			];
		return isUnique(table, foreign)
			? []
			: [
					issue(
						"JOIN_KEY_NOT_UNIQUE",
						[...path, "joins", name],
						`(${foreign.join(", ")}) is not a unique key of "${table.name}", so the join could repeat rows.`,
					),
				];
	});
}

/** Every column a source reads: its key, tenant, policy, members and join keys. */
export function columnsRead(model: Model, def: SourceDef): string[] {
	return [
		...new Set([
			...def.key,
			...(def.tenant !== undefined && "columns" in def.tenant
				? Object.values(def.tenant.columns)
				: []),
			...policyColumnsOf(model, def),
			...Object.values(def.dimensions).flatMap((d) => dimensionColumns(d)),
			...Object.values(def.measures).flatMap((m) => measureColumns(m)),
			...Object.values(def.joins ?? {}).flatMap((j) => j.on.map(([local]) => local)),
		]),
	];
}

function sourceIssues(model: Model, schema: DbSchema, name: string, def: SourceDef): Issue[] {
	const path = ["sources", name];
	const table = tableOf(schema, name, def);
	const label = def.sql === undefined ? `"${def.table ?? name}"` : `The sql of "${name}"`;
	if (table === undefined)
		return [
			issue(
				"TABLE_NOT_FOUND",
				path,
				def.sql === undefined
					? `There is no table ${label}.`
					: `${label} was not described: the connection cannot describe a query.`,
			),
		];
	const columns = (c: string) => table.columns.find((col) => col.name === c);
	const missing = columnsRead(model, def).filter((c) => columns(c) === undefined);
	const proven = takenOnWord(def) || isUnique(table, def.key);
	return [
		...missing.map((c) => issue("COLUMN_NOT_FOUND", path, `${label} has no column "${c}".`)),
		...(proven
			? []
			: [
					issue(
						"KEY_NOT_UNIQUE",
						[...path, "key"],
						`(${def.key.join(", ")}) is not a unique key of ${label}. Add one, or mark a view unproven.`,
					),
				]),
		...Object.entries(def.dimensions).flatMap(([d, dim]) => {
			const column = "column" in dim ? columns(dim.column) : undefined;
			return column === undefined ? [] : dimensionType(dim, column, [...path, "dimensions", d]);
		}),
		...Object.entries(def.measures).flatMap(([m, measure]) =>
			measureType(measure, columns, [...path, "measures", m], def.sql !== undefined),
		),
		...joinIssues(model, schema, def, path),
	];
}

/**
 * Checks a model against the database it reads, as `check` and `init` do: every table and
 * column exists, every key and join target is a unique key the database enforces, exact
 * numbers are stored as they say, and time and text columns have the types and collations
 * their dimensions read. Every problem is returned, with its path in the model.
 */
export function checkCatalog(model: Model, schema: DbSchema): Issue[] {
	return Object.entries(model.sources).flatMap(([name, def]) =>
		sourceIssues(model, schema, name, def),
	);
}
