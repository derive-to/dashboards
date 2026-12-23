// Local answers, part three: the part of a model a client reads to answer a tab's tiles from
// their slices. It holds nothing a viewer of the dashboard could not already read: the members
// the slices hold or read, and those the dashboard's controls and its own filter name.

import type { Doc } from "../document/types";
import { parseMemberId, resolveDimension } from "../model/member";
import type { DimensionDef, MeasureDef, Model } from "../model/types";
import { controlFields } from "../query/compose-tile";
import { stripIds, type WireFilter } from "../query/filter";
import { isSourceFilters } from "../query/picks";
import type { Picks } from "../query/types";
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
	...(def.places === undefined ? {} : { places: def.places }),
});

/** A measure as a client reads it: what it is, how it merges and how it is written; no storage. */
function localMeasure(def: MeasureDef, name: string): MeasureDef | undefined {
	const meta = metaOf(def);
	if (def.kind === "count") return { kind: "count", merge: def.merge, ...meta };
	if (def.kind === "ratio") {
		const { numerator, denominator } = def;
		const format = def.format === undefined ? {} : { format: def.format };
		return { kind: "ratio", numerator, denominator, merge: "none", ...format, ...meta };
	}
	if (def.kind !== "sum" && def.kind !== "min" && def.kind !== "max") return undefined;
	const written = {
		...(def.unit === undefined ? {} : { unit: def.unit }),
		...(def.format === undefined ? {} : { format: def.format }),
	};
	return { kind: def.kind, of: name, numeric: def.numeric, merge: def.merge, ...written, ...meta };
}

/**
 * The model a client answers a tab's tiles with from its slices. For each source a slice reads:
 * its time dimension, the fields the slices hold, the source's own fields the dashboard's
 * controls and own filter name, the measures the slices' columns read, and each ratio of two of
 * them. Each member keeps what composing a tile and answering it read (its kind, how it compares,
 * whether its groups add up, how its values merge and are written) on a column of its own name:
 * no table, sql, policy, join or filter of its own.
 */
export function localModel(
	model: Model,
	a: {
		doc: Doc;
		slices: readonly Slice[];
		/** The picks the slices were read under: the members a filter for each source names. */
		picks?: Picks;
		/** The measures the tiles name (`LocalPlan.measures`): a ratio is held only where named. */
		measures?: readonly string[];
		/** Whether the viewer may read a member: none they may not is in the client's model. */
		keep?: (member: string) => boolean;
	},
): Model {
	const keep = a.keep ?? (() => true);
	const sources: Model["sources"] = {};
	for (const source of new Set(a.slices.map((s) => s.source))) {
		const own = a.slices.filter((s) => s.source === source);
		const measures = localMeasures(model, source, { own, named: a.measures ?? [], keep });
		const named = namedOn(source, a.doc, own, a.picks ?? {});
		const dimensions = localDimensions(model, source, named, keep);
		for (const name of own.map((s) => parseMemberId(s.clock)?.name))
			if (name !== undefined)
				dimensions[name] = { kind: "time", column: name, storage: "timestamptz" };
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

/**
 * The members a client's model may hold (`localModel`), before access: for each source a slice
 * reads, the fields named and the measures its columns read. A server asks the viewer's access of
 * each, and passes `keep` the ones they may read.
 */
export function localMembers(
	model: Model,
	a: { doc: Doc; slices: readonly Slice[]; picks?: Picks; measures?: readonly string[] },
): string[] {
	return [...new Set(a.slices.map((s) => s.source))].flatMap((source) => {
		const own = a.slices.filter((s) => s.source === source);
		const fields = namedOn(source, a.doc, own, a.picks ?? {});
		const all = { own, named: a.measures ?? [], keep: () => true };
		const measures = Object.keys(localMeasures(model, source, all)).map((m) => `${source}.${m}`);
		return [...new Set([...fields, ...measures])];
	});
}

/** The members of a source a client composes with: the slices' fields, the controls', the dashboard filter's, the picks'. */
function namedOn(source: string, doc: Doc, own: readonly Slice[], picks: Picks): string[] {
	const picked = Object.values(picks).flatMap((p) => {
		const filter = isSourceFilters(p) ? p.bySource[source] : undefined;
		return filter === undefined ? [] : membersOf(filter);
	});
	return [
		...own.flatMap((s) => s.fields),
		...doc.controls.flatMap((c) => (c.kind === "filter" ? controlFields(c) : [])),
		...membersOf(stripIds(doc.scope.bySource[source] ?? { id: "", all: [] })),
		...picked,
	];
}

/** A field as a client composes with it: its kind, how it compares, whether its groups add up. */
function clientDimension(def: DimensionDef, name: string): DimensionDef {
	const label = def.label === undefined ? {} : { label: def.label };
	if (def.kind === "time") return { kind: "time", column: name, storage: "timestamptz", ...label };
	const plain = localDimension(def, name);
	return def.params === undefined ? plain : { ...plain, params: def.params };
}

/** A source's own fields among `named` the viewer may read, as a client composes with them. */
function localDimensions(
	model: Model,
	source: string,
	named: readonly string[],
	keep: (member: string) => boolean,
): Record<string, DimensionDef> {
	const dimensions: Record<string, DimensionDef> = {};
	for (const member of new Set(named)) {
		const ref = parseMemberId(member);
		const def = resolveDimension(model, source, member)?.dimension;
		if (ref !== undefined && ref.join === undefined && def !== undefined && keep(member))
			dimensions[ref.name] = clientDimension(def, ref.name);
	}
	return dimensions;
}

/**
 * A source's measures a client answers with: those the slices' columns read, and each ratio a
 * tile names whose two parts they read. No other measure of the source, shown or hidden.
 */
function localMeasures(
	model: Model,
	source: string,
	a: { own: readonly Slice[]; named: readonly string[]; keep: (member: string) => boolean },
): Record<string, MeasureDef> {
	const read = new Set(a.own.flatMap((s) => s.columns.map((c) => parseMemberId(c.measure)?.name)));
	const named = new Set(a.named);
	const measures: Record<string, MeasureDef> = {};
	for (const [name, def] of Object.entries(model.sources[source]?.measures ?? {})) {
		const id = `${source}.${name}`;
		const held =
			def.kind === "ratio"
				? named.has(id) && read.has(def.numerator) && read.has(def.denominator)
				: read.has(name);
		const kept = held && a.keep(id) ? localMeasure(def, name) : undefined;
		if (kept !== undefined) measures[name] = kept;
	}
	return measures;
}
