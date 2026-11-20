import { type ResultColumn, roleOf } from "@derive-to/dashboards-core";

// What a column holds, asked in one place by every reader: a tile, a chart's series, a
// drill's records.

/** Whether a column holds values: a measure or a calc. */
export const isValue = (column: ResultColumn) =>
	roleOf(column) === "measure" || roleOf(column) === "calc";

const NUMBER_TYPES: ReadonlySet<string> = new Set(["number", "int", "decimal", "float"]);

/** Whether a column's cells are numbers: a value, or a group that is a number. They are set to the right and never cut. */
export const isNumeric = (column: ResultColumn) => isValue(column) || NUMBER_TYPES.has(column.type);

/**
 * Whether a column is a measure or a calc of numbers, asked of what a formatter is given: its
 * role and type alone. A group that is a number (a year, an id) is not one: its text is a name.
 */
export function isNumberValue(
	column: Partial<Pick<ResultColumn, "id" | "role" | "type">> | undefined,
): boolean {
	// The role as its owner reads it: an answer from before columns said theirs says it by its id.
	const role = column?.role ?? (column?.id === undefined ? undefined : roleOf({ id: column.id }));
	return (role === "measure" || role === "calc") && NUMBER_TYPES.has(column?.type ?? "");
}

/** Whether a column's type holds numbers. */
export const isNumberType = (type: string) => NUMBER_TYPES.has(type);
