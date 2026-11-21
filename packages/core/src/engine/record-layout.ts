import { recordDimensions } from "../model/member";
import type { DimensionDef, Model, SourceDef } from "../model/types";
import type { Cell } from "../query/types";
import { formatTextTime, wholeMicros } from "../time/instant";
import type { Primitive } from "../types/primitives";
import { sourceDef } from "./access";

/**
 * One page of a source's rows: the member ids of the columns, the rows, and when more follow,
 * the cursor of the page after it (`encodeCursor`).
 */
export type RecordPage = {
	columns: readonly string[];
	rows: Cell[][];
	/** Each row's values of the source's key columns, in key order. */
	keys?: Primitive[][];
	next?: string;
};

export type Column = { id: string; dim: DimensionDef };

/**
 * Which columns a page shows and how it is ordered, when a caller decides (a drill's items):
 * dimension names of the source. Each is checked to be one a records view may show.
 */
export type RecordShape = {
	columns?: readonly string[];
	order?: readonly (readonly [string, "asc" | "desc"])[];
};

/** The columns a records view shows, from the model's one rule (`recordDimensions`), or the caller's. */
function columnsOf(model: Model, name: string, def: SourceDef, shape?: RecordShape): Column[] {
	return (shape?.columns ?? recordDimensions(model, name)).flatMap((n) => {
		const dim = def.dimensions[n];
		return dim === undefined ? [] : [{ id: `${name}.${n}`, dim }];
	});
}

/** Newest first by the source's time dimension unless `records.order` says otherwise. */
function orderOf(def: SourceDef): readonly (readonly [string, "asc" | "desc"])[] {
	if (def.records?.order !== undefined) return def.records.order;
	return def.time === undefined ? [] : [[def.time, "desc"]];
}

export function decode({ id, dim }: Column, raw: unknown): Cell {
	if (raw === null || raw === undefined) return null;
	if (dim.kind === "time") return formatTextTime(wholeMicros(raw, id));
	if (typeof raw === "bigint") return raw.toString();
	if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") return raw;
	return raw instanceof Date ? raw.toISOString() : JSON.stringify(raw);
}

/** What a records view of a source reads: its columns, its order, and its key, which breaks every tie. */
export function recordLayout(model: Model, source: string, shape?: RecordShape) {
	const def = sourceDef(model, source);
	return {
		def,
		columns: columnsOf(model, source, def, shape),
		order: shape?.order ?? orderOf(def),
		key: def.key,
	};
}
