import type { DbSchema, IntrospectingConnection } from "@derive-to/dashboards-core";
import { columnsRead, type DraftSource, type Imported } from "./draft";

type Query = DraftSource & { relation: { sql: string } };
type Columns = DbSchema["tables"][number]["columns"];

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * A query's columns as the database gives them: the ones its members read and the tenant's,
 * else only its members' (a query with no tenant column is then named by tenancy), else a note.
 */
async function describe(
	connection: IntrospectingConnection,
	d: Query,
	tenant: readonly string[],
	notes: string[],
): Promise<Columns | undefined> {
	const read = columnsRead(d);
	try {
		return await connection.describe?.(d.relation.sql, [...new Set([...read, ...tenant])]);
	} catch {
		try {
			return await connection.describe?.(d.relation.sql, read);
		} catch (error) {
			notes.push(`${d.name}: its sql does not run: ${message(error)}`);
			return undefined;
		}
	}
}

/**
 * The database's tables, with each draft's own sql described as the columns it gives (under
 * `sql:<source>`, as `check` describes it), for exact storage of every source.
 */
export async function catalogOf(
	connection: IntrospectingConnection,
	imported: Imported,
	tenant: readonly string[],
): Promise<DbSchema> {
	const schema = await connection.introspect();
	const queries = imported.sources.filter((d): d is Query => "sql" in d.relation);
	const described = await Promise.all(
		queries.map(async (d) => {
			const columns = await describe(connection, d, tenant, imported.notes);
			if (columns === undefined) return [];
			const name = `sql:${d.name}`;
			return [{ name, kind: "query" as const, columns, keys: [], foreignKeys: [], checks: [] }];
		}),
	);
	return { tables: [...schema.tables, ...described.flat()] };
}
