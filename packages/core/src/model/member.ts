import type { DimensionDef, MeasureDef, Model } from "./types";

/** A member id: `source.name` for an own member, `source.join.name` one join away. */
export type MemberRef = { source: string; join?: string; name: string };

/** The one place member ids are parsed. Undefined for anything else, never a guess. */
export function parseMemberId(id: string): MemberRef | undefined {
	const parts = id.split(".");
	if (parts.some((part) => part === "")) return undefined;
	const [source, second, third, ...rest] = parts;
	if (source === undefined || second === undefined || rest.length > 0) return undefined;
	return third === undefined ? { source, name: second } : { source, join: second, name: third };
}

export type ResolvedDimension = { source: string; join?: string; dimension: DimensionDef };

function ownDimension(model: Model, source: string, name: string): ResolvedDimension | undefined {
	const dimension = model.sources[source]?.dimensions[name];
	return dimension === undefined ? undefined : { source, dimension };
}

function joinedDimension(
	model: Model,
	source: string,
	join: string,
	name: string,
): ResolvedDimension | undefined {
	const def = model.sources[source]?.joins?.[join];
	if (def === undefined || def.relationship === "one_to_many") return undefined;
	const dimension = model.sources[def.to]?.dimensions[name];
	return dimension === undefined ? undefined : { source: def.to, join, dimension };
}

/**
 * The dimension a member id names, seen from `sourceName`: own, or one hop through a join
 * that reaches at most one row. Undefined when it does not exist.
 */
export function resolveDimension(
	model: Model,
	sourceName: string,
	id: string,
): ResolvedDimension | undefined {
	const ref = parseMemberId(id);
	if (ref === undefined || ref.source !== sourceName) return undefined;
	return ref.join === undefined
		? ownDimension(model, sourceName, ref.name)
		: joinedDimension(model, sourceName, ref.join, ref.name);
}

/** The measure a member id names. Measures are always the source's own. */
export function resolveMeasure(
	model: Model,
	sourceName: string,
	id: string,
): MeasureDef | undefined {
	const ref = parseMemberId(id);
	if (ref === undefined || ref.source !== sourceName || ref.join !== undefined) return undefined;
	return model.sources[sourceName]?.measures[ref.name];
}

/**
 * The dimensions a records view of a source shows, by name: its `records.columns`, or every
 * dimension that is neither hidden nor sensitive.
 */
export function recordDimensions(model: Model, sourceName: string): string[] {
	const def = model.sources[sourceName];
	if (def === undefined) return [];
	const names =
		def.records?.columns ??
		Object.entries(def.dimensions)
			.filter(([, d]) => d.hidden !== true && d.sensitive !== true)
			.map(([n]) => n);
	return names.filter((n) => def.dimensions[n] !== undefined);
}
