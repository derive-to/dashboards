import { isDrillField, sourceOf } from "./member";
import { isSensitive, sensitiveNames } from "./sensitive";
import type { DimensionDef, Model } from "./types";

/** A dimension's place in a default records view: text first, then time, then the rest. */
function shownRank(def: DimensionDef, isTime: boolean): number {
	if (def.kind === "string" || def.kind === "ref" || def.kind === "bucket") return 0;
	if (def.kind === "expr" && def.type === "string") return 0;
	return isTime ? 1 : 2;
}

/** A records view's columns when the source names none: up to this many of its dimensions. */
const DEFAULT_RECORD_COLUMNS = 12;

/**
 * The dimensions a records view of a source shows, by name: its `records.columns`, or else up
 * to twelve that are neither hidden, sensitive (marked so, or reading a sensitive column) nor
 * `drill: false`: its text fields, then its time field, then numbers and booleans, each in the
 * model's order. The same rule serves the records endpoint and a drill's Items.
 */
export function recordDimensions(model: Model, sourceName: string): string[] {
	const def = sourceOf(model, sourceName);
	if (def === undefined) return [];
	// The field that names each row leads, so a table of rows says which row is which.
	const title = def.records?.title;
	const named = title !== undefined && def.dimensions[title] !== undefined ? title : undefined;
	const lead = (names: string[]) =>
		named === undefined || names.includes(named) ? names : [named, ...names];
	if (def.records?.columns !== undefined)
		return lead(def.records.columns.filter((n) => def.dimensions[n] !== undefined));
	const time = def.time ?? Object.entries(def.dimensions).find(([, d]) => d.kind === "time")?.[0];
	const rank = ([n, d]: [string, DimensionDef]) => shownRank(d, n === time);
	const sensitive = sensitiveNames(model, sourceName);
	const shown = Object.entries(def.dimensions)
		// A drill's own fields (`drillModel`) are never a default column.
		.filter(([n]) => !isDrillField(n) && n !== named)
		.filter(([n, d]) => d.hidden !== true && !sensitive.has(n) && d.drill !== false)
		.filter(([n, d]) => d.kind !== "time" || n === time)
		.toSorted((a, b) => rank(a) - rank(b))
		.map(([n]) => n);
	return lead(shown.slice(0, DEFAULT_RECORD_COLUMNS - (named === undefined ? 0 : 1)));
}

/**
 * The order a records view of a source reads in when the caller names none: its
 * `records.order`, else newest first by its time dimension, else none (its key alone).
 *
 * Never by a sensitive time (marked so, or on a column a sensitive member marks): the rows are
 * shown to everyone who sees the tile, and their order would tell the time's values, so such a
 * source reads in key order, for everyone alike. The model check refuses a sensitive
 * `records.order` outright (`RECORD_COLUMN_SENSITIVE`); a source's `time` is not refused, since
 * it does far more than order rows. A hidden time still orders: `hidden` is a listing flag.
 */
export function recordOrder(
	model: Model,
	sourceName: string,
): readonly (readonly [string, "asc" | "desc"])[] {
	const def = sourceOf(model, sourceName);
	if (def?.records?.order !== undefined) return def.records.order;
	if (def?.time === undefined || isSensitive(model, sourceName, def.time)) return [];
	return [[def.time, "desc"]];
}
