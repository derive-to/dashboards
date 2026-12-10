// Local answers, part three: the part of a model a client reads to answer a tab's tiles from
// their slices. It holds nothing a viewer of the dashboard could not already read: the members
// the slices hold or read, and those the dashboard's controls and its own filter name.

import type { Doc } from "../document/types";
import { parseMemberId, resolveDimension } from "../model/member";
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

/** What a measure says beside its kind: its label and which way is better, where set. */
const metaOf = (def: MeasureDef) => ({
	...(def.label === undefined ? {} : { label: def.label }),
	...(def.better === undefined ? {} : { better: def.better }),
});

/** A measure as a client reads it: what it is, how it merges and how it is written; no storage. */
function localMeasure(def: MeasureDef, name: string): MeasureDef | undefined {
	if (def.kind === "count") return { kind: "count", merge: def.merge, ...metaOf(def) };
	const format = def.kind !== "count" && def.format !== undefined ? { format: def.format } : {};
	if (def.kind === "ratio") {
		const { numerator, denominator } = def;
		return { kind: "ratio", numerator, denominator, merge: "none", ...format, ...metaOf(def) };
	}
	if (def.kind !== "sum" && def.kind !== "min" && def.kind !== "max") return undefined;
	const unit = def.unit === undefined ? {} : { unit: def.unit };
	const { kind, numeric, merge } = def;
	return { kind, of: name, numeric, merge, ...unit, ...format, ...metaOf(def) } as MeasureDef;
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
		const measures = localMeasures(model, source, own);
		const dimensions = localDimensions(model, source, a.doc, own);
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

/** A source's fields a client composes and answers with: the slices', the controls', the dashboard filter's, the clock. */
function localDimensions(
	model: Model,
	source: string,
	doc: Doc,
	own: readonly Slice[],
): Record<string, DimensionDef> {
	const named = [
		...own.flatMap((s) => s.fields),
		...doc.controls.flatMap((c) => (c.kind === "filter" ? controlFields(c) : [])),
		...membersOf(doc.scope.bySource[source] ?? { all: [] }),
	];
	const dimensions: Record<string, DimensionDef> = {};
	for (const member of new Set(named)) {
		const ref = parseMemberId(member);
		const def = resolveDimension(model, source, member)?.dimension;
		if (ref !== undefined && ref.join === undefined && def !== undefined)
			dimensions[ref.name] = localDimension(def, ref.name);
	}
	for (const name of own.map((s) => parseMemberId(s.clock)?.name))
		if (name !== undefined)
			dimensions[name] = { kind: "time", column: name, storage: "timestamptz" };
	return dimensions;
}

/** A source's measures the slices' columns read, and each ratio of two of them. */
function localMeasures(
	model: Model,
	source: string,
	own: readonly Slice[],
): Record<string, MeasureDef> {
	const read = new Set(own.flatMap((s) => s.columns.map((c) => parseMemberId(c.measure)?.name)));
	const measures: Record<string, MeasureDef> = {};
	for (const [name, def] of Object.entries(model.sources[source]?.measures ?? {})) {
		const parts = def.kind === "ratio" ? [def.numerator, def.denominator] : [name];
		const kept = parts.every((p) => read.has(p)) ? localMeasure(def, name) : undefined;
		if (kept !== undefined) measures[name] = kept;
	}
	return measures;
}
