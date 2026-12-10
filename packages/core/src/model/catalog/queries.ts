import type { Issue } from "../../types/primitives";
import type { DbSchema, IntrospectingConnection } from "../../types/source";
import type { Model } from "../types";
import { columnsRead, queryTableName } from "./check";

/**
 * The schema with each source's own sql described as a table of the columns the source reads,
 * so `checkCatalog` checks those columns' types as it does a table's. A query that does not
 * run, or lacks a column, is an issue with the database's own message.
 */
export async function describeQueries(
	model: Model,
	connection: Pick<IntrospectingConnection, "describe">,
	schema: DbSchema,
): Promise<{ schema: DbSchema; issues: Issue[] }> {
	const queries = Object.entries(model.sources).flatMap(([name, def]) =>
		def.sql === undefined ? [] : [{ name, sql: def.sql, columns: columnsRead(model, def) }],
	);
	const described = await Promise.all(
		queries.map(async (q) => {
			if (connection.describe === undefined) return { name: q.name };
			try {
				return { name: q.name, columns: await connection.describe(q.sql, q.columns) };
			} catch (error) {
				return { name: q.name, error: error instanceof Error ? error.message : String(error) };
			}
		}),
	);
	const tables = described.flatMap((d) =>
		"columns" in d && d.columns !== undefined
			? [
					{
						name: queryTableName(d.name),
						kind: "query" as const,
						columns: d.columns,
						keys: [],
						foreignKeys: [],
						checks: [],
					},
				]
			: [],
	);
	const issues = described.flatMap((d): Issue[] =>
		"error" in d && d.error !== undefined
			? [{ code: "SQL_NOT_RUNNABLE", path: ["sources", d.name, "sql"], message: d.error }]
			: [],
	);
	return { schema: { ...schema, tables: [...schema.tables, ...tables] }, issues };
}
