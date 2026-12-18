import { type DbTableName, StartError } from "@derive-to/dashboards-core";

/** Text no table's name holds, and a database refuses as a value: a NUL, or half of a surrogate pair. */
const UNNAMEABLE = /[\0\p{Surrogate}]/u;

const isName = (value: unknown): value is DbTableName =>
	typeof value === "object" &&
	value !== null &&
	"schema" in value &&
	"name" in value &&
	typeof value.schema === "string" &&
	typeof value.name === "string";

/**
 * The tables a connection is asked to read, each once, in the order first asked, less any whose
 * name no table can have. Anything but a list of `{ schema, name }` is refused, so a caller is
 * told what to pass and a driver never meets it.
 */
export function askedTables(tables: unknown): DbTableName[] {
	if (!Array.isArray(tables) || !tables.every((t): t is DbTableName => isName(t)))
		throw new StartError("OPTIONS_INVALID", [
			{
				path: ["tables"],
				message: "Pass the tables to read as an array of { schema, name }, each a string.",
			},
		]);
	const once = new Map<string, DbTableName>();
	for (const { schema, name } of tables)
		if (!UNNAMEABLE.test(schema) && !UNNAMEABLE.test(name))
			once.set(JSON.stringify([schema, name]), { schema, name });
	return [...once.values()];
}
