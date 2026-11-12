import type { DimensionDef, Model, SourceDef } from "../model/types";
import type { Cell } from "../query/types";
import { formatTextTime } from "../time/instant";
import { sourceDef } from "./access";

/** One page of a source's rows: the member ids of the columns, the rows, and the next offset. */
export type RecordPage = { columns: readonly string[]; rows: Cell[][]; next?: number };

export type Column = { id: string; dim: DimensionDef };

/** The columns a records view shows: the source's `records.columns`, or every visible dimension. */
function columnsOf(name: string, def: SourceDef): Column[] {
	const names =
		def.records?.columns ??
		Object.entries(def.dimensions)
			.filter(([, d]) => d.hidden !== true && d.sensitive !== true)
			.map(([n]) => n);
	return names.flatMap((n) => {
		const dim = def.dimensions[n];
		return dim === undefined ? [] : [{ id: `${name}.${n}`, dim }];
	});
}

/** Newest first by the source's time dimension unless `records.order` says otherwise. */
function orderOf(def: SourceDef): readonly (readonly [string, "asc" | "desc"])[] {
	if (def.records !== undefined) return def.records.order;
	return def.time === undefined ? [] : [[def.time, "desc"]];
}

export function decode(dim: DimensionDef, raw: unknown): Cell {
	if (raw === null || raw === undefined) return null;
	if (dim.kind === "time") return formatTextTime(Number(raw));
	if (typeof raw === "bigint") return raw.toString();
	if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") return raw;
	return raw instanceof Date ? raw.toISOString() : JSON.stringify(raw);
}

/** What a records view of a source reads: its columns, its order, and its key, which breaks every tie. */
export function recordLayout(model: Model, source: string) {
	const def = sourceDef(model, source);
	return { def, columns: columnsOf(source, def), order: orderOf(def), key: def.key };
}
