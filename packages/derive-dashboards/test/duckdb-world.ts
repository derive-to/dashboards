import type { IntrospectingConnection, Model } from "@derive-to/dashboards-core";
import { type EngineInput, runQuery } from "@derive-to/dashboards-core/engine";
import { DuckDBInstance } from "@duckdb/node-api";
import { columnTypes, storable } from "../../core/conformance/fixture-columns";
import type { DataRow } from "../../core/src/oracle/index";
import { duckdbConnection } from "../src/duckdb/connection";

const quote = (s: string) => `"${s.replaceAll('"', '""')}"`;
function cell(type: string, value: unknown) {
	const v = storable(type, value);
	if (v === null || v === undefined) return null;
	if (
		typeof v === "number" ||
		typeof v === "boolean" ||
		typeof v === "string" ||
		typeof v === "bigint"
	)
		return v;
	throw new Error("unexpected fixture value");
}
export async function world(model: Model, data: Readonly<Record<string, readonly DataRow[]>>) {
	const db = await DuckDBInstance.create(":memory:");
	const c = await db.connect();
	const stored: Record<string, DataRow[]> = {};
	try {
		for (const [name, source] of Object.entries(model.sources)) {
			if (source.sql !== undefined) continue;
			const rows = data[name] ?? [];
			const columns = [...columnTypes(model, name, rows)];
			if (columns.length === 0) columns.push(["id", "text"]);
			const table = quote(source.table ?? name);
			// The common fixture includes Postgres numeric NaN and out-of-range decimals,
			// so those columns carry their original text; ordinary DECIMALs have separate coverage.
			const defs = columns
				.map(([n, t]) => {
					const values = rows.map((r) => r[n]).filter((v) => v !== null && v !== undefined);
					const integral =
						t === "numeric" &&
						values.every((v) => typeof v === "number" && Number.isSafeInteger(v));
					const type = t === "numeric" ? (integral ? "BIGINT" : "VARCHAR") : t;
					return `${quote(n)} ${type}`;
				})
				.join(",");
			// oxlint-disable-next-line no-await-in-loop -- create each fixture before loading it
			await c.run(`CREATE TABLE ${table} (${defs})`);
			for (const row of rows) {
				const values = columns.map(([n, t]) => cell(t, row[n]));
				// oxlint-disable-next-line no-await-in-loop -- one dedicated fixture connection
				await c.run(`INSERT INTO ${table} VALUES (${values.map(() => "?").join(",")})`, values);
			}
			// Give the oracle the physical rows too, including the driver's lossless BIGINT text.
			// oxlint-disable-next-line no-await-in-loop -- read each completed fixture table
			const result = await c.runAndReadAll(`SELECT * FROM ${table}`);
			stored[name] = result.getRowObjectsJson().map((row) =>
				Object.fromEntries(
					Object.entries(row).map(([k, v]) => {
						if (typeof v === "object" && v !== null)
							throw new Error("expected a scalar fixture cell");
						return [k, v] as const;
					}),
				),
			);
			result.closeSync();
		}
	} finally {
		c.closeSync();
	}
	return { db, stored, connection: duckdbConnection(db) };
}

export function runOptions() {
	return { signal: new AbortController().signal, deadline: Date.now() + 30000, maxRows: 5000 };
}
export async function readAnswer(connection: IntrospectingConnection, input: EngineInput) {
	const read = await connection.session(runOptions(), (s) =>
		runQuery(input, s, connection.dialect),
	);
	return read.value.answer;
}
