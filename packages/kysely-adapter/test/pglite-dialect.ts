import type { PGlite } from "@electric-sql/pglite";
import {
	type PostgresCursor,
	PostgresDialect,
	type PostgresPoolClient,
	type PostgresQueryResult,
} from "kysely";

const COMMANDS = ["UPDATE", "DELETE", "INSERT", "SELECT", "MERGE"] as const;
type Command = (typeof COMMANDS)[number];

const commandOf = (text: string): Command => {
	const first = text.trimStart().split(/\s/u)[0]?.toUpperCase();
	return COMMANDS.find((c) => c === first) ?? "SELECT";
};

/** PGlite as the one client of a pool, as Kysely's Postgres dialect expects. One session, as PGlite has. */
class PGliteClient implements PostgresPoolClient {
	readonly #db: PGlite;
	constructor(db: PGlite) {
		this.#db = db;
	}
	query<R>(sql: string, parameters: ReadonlyArray<unknown>): Promise<PostgresQueryResult<R>>;
	query<R>(cursor: PostgresCursor<R>): PostgresCursor<R>;
	query<R>(
		sql: string | PostgresCursor<R>,
		parameters: ReadonlyArray<unknown> = [],
	): Promise<PostgresQueryResult<R>> | PostgresCursor<R> {
		if (typeof sql !== "string") throw new TypeError("The PGlite test client does not stream.");
		return this.#db.query<R>(sql, [...parameters]).then((result) => ({
			rows: result.rows,
			rowCount: result.affectedRows ?? result.rows.length,
			command: commandOf(sql),
		}));
	}
	release(): void {}
}

/** Kysely's Postgres dialect over PGlite, for tests. */
export function pgliteDialect(db: PGlite): PostgresDialect {
	const client = new PGliteClient(db);
	return new PostgresDialect({
		pool: { connect: () => Promise.resolve(client), end: () => Promise.resolve(), options: {} },
	});
}
