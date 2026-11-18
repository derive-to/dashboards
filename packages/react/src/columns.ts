import { type ResultColumn, roleOf } from "@derive-to/dashboards-core";

// What a column holds, asked in one place by every reader: a tile, a chart's series, a
// drill's records.

/** Whether a column holds values: a measure or a calc. */
export const isValue = (column: ResultColumn) =>
	roleOf(column) === "measure" || roleOf(column) === "calc";

const NUMBER_TYPES: ReadonlySet<string> = new Set(["number", "int", "decimal", "float"]);

/** Whether a column's type holds numbers. */
export const isNumberType = (type: string) => NUMBER_TYPES.has(type);
