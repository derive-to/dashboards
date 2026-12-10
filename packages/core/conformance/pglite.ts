import { PGlite } from "@electric-sql/pglite";
import { foldFunctionSql } from "../src/engine/postgres";
import type { Model, ReadSession } from "../src/index";
import type { DataRow } from "../src/oracle/index";
import { columnTypes, storable } from "./fixture-columns";

type Rows = Readonly<Record<string, readonly DataRow[]>>;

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
