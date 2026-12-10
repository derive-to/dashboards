import type { Model, TimeStorage } from "../src/index";
import { exprLinearTerms } from "../src/model/validate/expr";
import type { DataRow } from "../src/oracle/index";
import { parseDate, parseNaiveTime, parseTextTime } from "../src/time/instant";

function storageType(storage: TimeStorage): string {
	if (storage === "timestamptz") return "timestamptz";
	if (storage === "date") return "date";
	if (storage === "epoch_ms" || storage === "epoch_s") return "double precision";
	if (typeof storage === "object" && "timestamp" in storage) return "timestamp";
	return "text";
}

function valueType(value: unknown): string {
	if (typeof value === "number") return Number.isInteger(value) ? "bigint" : "double precision";
	return typeof value === "boolean" ? "boolean" : "text";
}

/** Column types: declared time storage and exact measures first, then the values' own type. */
export function columnTypes(
	model: Model,
	source: string,
	rows: readonly DataRow[],
): Map<string, string> {
	const def = model.sources[source];
	const declared = [
		...Object.values(def?.dimensions ?? {}).flatMap((d) =>
			d.kind === "time" ? [[d.column, storageType(d.storage)] as const] : [],
		),
		...Object.values(def?.measures ?? {}).flatMap((m) =>
			"numeric" in m && m.numeric !== "float"
				? exprLinearTerms(m.of).map((t) => [t.column, "numeric"] as const)
				: [],
		),
	];
	const types = new Map<string, string>(declared);
	const cells = rows.flatMap((row) => Object.entries(row));
	for (const [column, value] of cells.filter(([, v]) => v !== null)) {
		if (!types.has(column)) types.set(column, valueType(value));
	}
	for (const [column] of cells) if (!types.has(column)) types.set(column, "text");
	return types;
}

/** A value the column type cannot hold is NULL, as it would be in a real table. */
export function storable(type: string, value: unknown): unknown {
	if (typeof value !== "string") return value;
	if (type === "timestamptz") return parseTextTime(value) === undefined ? null : value;
	if (type === "date") return parseDate(value) === undefined ? null : value;
	if (type === "timestamp") return parseNaiveTime(value) === undefined ? null : value;
	return value;
}
