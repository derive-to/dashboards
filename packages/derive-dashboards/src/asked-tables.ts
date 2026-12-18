import { type DbTableName, StartError } from "@derive-to/dashboards-core";

/** Text no table's name holds, and a database refuses as a value: a NUL, or half of a surrogate pair. */
const UNNAMEABLE = /[\0\p{Surrogate}]/u;

const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);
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
	// Copied, so a hole in a sparse list is seen as the missing table it is.
	const list = isList(tables) ? [...tables] : undefined;
	if (list === undefined || !list.every((t): t is DbTableName => isName(t)))
		throw new StartError("OPTIONS_INVALID", [
			{
				path: ["tables"],
				message: "Pass the tables to read as an array of { schema, name }, each a string.",
			},
		]);
	const once = new Map<string, DbTableName>();
	for (const { schema, name } of list)
		if (!UNNAMEABLE.test(schema) && !UNNAMEABLE.test(name))
			once.set(JSON.stringify([schema, name]), { schema, name });
	return [...once.values()];
}
