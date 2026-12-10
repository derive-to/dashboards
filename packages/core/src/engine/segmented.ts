// The engine's read of one query on a SQL database: `readQuery` with the SQL reader.

import type { ReadSession } from "../types/source";
import type { Dialect } from "./dialect";
import { postgres } from "./postgres";
import { readQuery } from "./read-query";
import { sqlReader } from "./sql-reader";
import type { EngineInput, Ran } from "./types";

export { readQuery } from "./read-query";

/** Answers a query on a SQL database through one session: `readQuery` with the SQL reader. */
export function runQuery(
	input: EngineInput,
	session: ReadSession,
	dialect: Dialect = postgres,
): Promise<Ran> {
	return readQuery(input, sqlReader(session, dialect));
}
