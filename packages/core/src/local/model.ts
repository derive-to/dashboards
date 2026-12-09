// Local answers, part three: the part of a model a client reads to answer a tab's tiles from
// their slices. It holds nothing a viewer of the dashboard could not already read: the members
// the slices hold or read, and those the dashboard's controls and its own filter name.

import type { Doc } from "../document/types";
import { parseMemberId, resolveDimension, resolveMeasure } from "../model/member";
import type { DimensionDef, MeasureDef, Model } from "../model/types";
import { controlFields } from "../query/compose-tile";
import type { WireFilter } from "../query/filter";
import { localDimension, type Slice } from "./slice";

/** The members a filter names, the source's own. */
const membersOf = (filter: WireFilter): string[] => {
	if ("all" in filter) return filter.all.flatMap(membersOf);
	if ("any" in filter) return filter.any.flatMap(membersOf);
	if ("not" in filter) return membersOf(filter.not);
	return "member" in filter ? [filter.member] : [];
};

/** A measure as a client reads it: what it is, how it merges and how it is written; no storage. */
function localMeasure(def: MeasureDef, name: string): MeasureDef | undefined {
	const meta = {
		...(def.label === undefined ? {} : { label: def.label }),
		...(def.better === undefined ? {} : { better: def.better }),
	};
	if (def.kind === "count") return { kind: "count", merge: def.merge, ...meta };
	if (def.kind === "ratio")
		return {
			kind: "ratio",
			numerator: def.numerator,
			denominator: def.denominator,
			merge: "none",
			...(def.format === undefined ? {} : { format: def.format }),
			...meta,
		};
	if (def.kind !== "sum" && def.kind !== "min" && def.kind !== "max") return undefined;
	return {
		kind: def.kind,
		of: name,
		numeric: def.numeric,
		merge: def.merge,
		...(def.unit === undefined ? {} : { unit: def.unit }),
		...(def.format === undefined ? {} : { format: def.format }),
		...meta,
	};
}

/**
 * The model a client answers a tab's tiles with from its slices. For each source a slice reads:
 * its time dimension, the fields the slices hold, the source's own fields the dashboard's
 * controls and own filter name, the measures the slices' columns read, and each ratio of two of
 * them. Each member keeps what composing a tile and answering it read (its kind, how it compares,
 * whether its groups add up, how its values merge and are written) on a column of its own name:
 * no table, sql, policy, join or filter of its own.
 */
export function localModel(model: Model, a: { doc: Doc; slices: readonly Slice[] }): Model {
	const sources: Model["sources"] = {};
	for (const source of new Set(a.slices.map((s) => s.source))) {
		const own = a.slices.filter((s) => s.source === source);
		const named = [
			...own.flatMap((s) => s.fields),
			...a.doc.controls.flatMap((c) => (c.kind === "filter" ? controlFields(c) : [])),
			...membersOf(a.doc.scope.bySource[source] ?? { all: [] }),
		];
		const dimensions: Record<string, DimensionDef> = {};
		for (const member of new Set(named)) {
			const ref = parseMemberId(member);
			const def = resolveDimension(model, source, member)?.dimension;
			if (ref === undefined || ref.join !== undefined || def === undefined) continue;
			dimensions[ref.name] = localDimension(def, ref.name);
		}
		for (const s of own) {
			const name = parseMemberId(s.clock)?.name;
			if (name !== undefined)
				dimensions[name] = { kind: "time", column: name, storage: "timestamptz" };
		}
		const read = new Set(own.flatMap((s) => s.columns.map((c) => parseMemberId(c.measure)?.name)));
		const measures: Record<string, MeasureDef> = {};
		for (const [name, def] of Object.entries(model.sources[source]?.measures ?? {})) {
			const parts = def.kind === "ratio" ? [def.numerator, def.denominator] : [name];
			if (!parts.every((p) => read.has(p))) continue;
			const kept = localMeasure(def, name);
			if (kept !== undefined && resolveMeasure(model, source, `${source}.${name}`) !== undefined)
				measures[name] = kept;
		}
		sources[source] = {
			table: source,
			in: "local",
			key: ["k"],
			policy: "all",
			measures,
			dimensions,
		};
	}
	return { version: 1, sources };
}
