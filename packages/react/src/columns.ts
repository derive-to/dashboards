import { type ResultColumn, roleOf } from "@derive-to/dashboards-core";

// What a column holds, asked in one place by every reader: a tile, a chart's series, a
// drill's records.

/** Whether a column holds values: a measure or a calc. */
export const isValue = (column: ResultColumn) =>
	roleOf(column) === "measure" || roleOf(column) === "calc";

const NUMBER_TYPES: ReadonlySet<string> = new Set(["number", "int", "decimal", "float"]);

/** Whether a column's cells are numbers: a value, or a group that is a number. They are set to the right and never cut. */
export const isNumeric = (column: ResultColumn) => isValue(column) || NUMBER_TYPES.has(column.type);

/** Whether a column's type holds numbers. */
export const isNumberType = (type: string) => NUMBER_TYPES.has(type);
