import { PGlite } from "@electric-sql/pglite";
import { foldFunctionSql } from "../src/engine/postgres";
import type { Model, ReadSession, TimeStorage } from "../src/index";
import { exprLinearTerms } from "../src/model/validate/expr";
import type { DataRow } from "../src/oracle/index";
import { parseDate, parseNaiveTime, parseTextTime } from "../src/time/instant";

type Rows = Readonly<Record<string, readonly DataRow[]>>;

function storageType(storage: TimeStorage): string {
	if (storage === "timestamptz") return "timestamptz";
	if (storage === "date") return "date";
	if (storage === "epoch_ms" || storage === "epoch_s") return "double precision";
	if (typeof storage === "object" && "timestamp" in storage) return "timestamp";
	return "text";
}

function valueType(value: unknown): string {
	if (typeof value === "number") return Number.isInteger(value) ? "bigint" : "double precision";
	return typeof value === "boolean" ? "boolean" : "text";
}

/** Column types: declared time storage and exact measures first, then the values' own type. */
function columnTypes(model: Model, source: string, rows: readonly DataRow[]): Map<string, string> {
	const def = model.sources[source];
	const declared = [
		...Object.values(def?.dimensions ?? {}).flatMap((d) =>
			d.kind === "time" ? [[d.column, storageType(d.storage)] as const] : [],
		),
		...Object.values(def?.measures ?? {}).flatMap((m) =>
			"numeric" in m && m.numeric !== "float"
				? exprLinearTerms(m.of).map((t) => [t.column, "numeric"] as const)
				: [],
		),
	];
	const types = new Map<string, string>(declared);
	const cells = rows.flatMap((row) => Object.entries(row));
	for (const [column, value] of cells.filter(([, v]) => v !== null)) {
		if (!types.has(column)) types.set(column, valueType(value));
	}
	for (const [column] of cells) if (!types.has(column)) types.set(column, "text");
	return types;
}

/** A value the column type cannot hold is NULL, as it would be in a real table. */
function storable(type: string, value: unknown): unknown {
	if (typeof value !== "string") return value;
	if (type === "timestamptz") return parseTextTime(value) === undefined ? null : value;
	if (type === "date") return parseDate(value) === undefined ? null : value;
	if (type === "timestamp") return parseNaiveTime(value) === undefined ? null : value;
	return value;
}

const q = (name: string) => `"${name.replaceAll('"', '""')}"`;

type Table = { table: string; columns: [string, string][]; rows: readonly DataRow[] };

async function load(db: PGlite, t: Table): Promise<void> {
	const names = t.columns.map(([c]) => q(c)).join(", ");
	await db.exec(
		`CREATE TABLE ${q(t.table)} (${t.columns.map(([c, ty]) => `${q(c)} ${ty}`).join(", ")})`,
	);
	if (t.rows.length === 0) return;
	const width = t.columns.length;
	const tuples = t.rows.map(
		(_r, i) => `(${t.columns.map((_c, j) => `$${i * width + j + 1}`).join(", ")})`,
	);
	const values = t.rows.flatMap((row) => t.columns.map(([c, ty]) => storable(ty, row[c] ?? null)));
	await db.query(`INSERT INTO ${q(t.table)} (${names}) VALUES ${tuples.join(", ")}`, values);
}

/** A Postgres database holding a fixture's rows, with the fold function installed. */
export async function fixtureDatabase(model: Model, data: Rows): Promise<PGlite> {
	const db = new PGlite();
	await db.exec(foldFunctionSql());
	// A source of its own sql reads the other sources' tables; it has none to make.
	const tabled = Object.entries(model.sources).filter(([, source]) => source.sql === undefined);
	const tables = tabled.map(([name, source]): Table => {
		const rows = data[name] ?? [];
		const columns = [...columnTypes(model, name, rows).entries()];
		return {
			table: source.table ?? name,
			columns: columns.length === 0 ? [["id", "text"]] : columns,
			rows,
		};
	});
	await tables.reduce((done, t) => done.then(() => load(db, t)), Promise.resolve());
	return db;
}

/** A read session over PGlite, rows as arrays. */
export function session(db: PGlite): ReadSession {
	return {
		async run(statement) {
			const result = await db.query<unknown[]>(statement.text, [...statement.params], {
				rowMode: "array",
			});
			return { rows: result.rows };
		},
	};
}
