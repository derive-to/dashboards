import { resolveDimension } from "../../model/member";
import type { DimensionDef, Model, SourceDef } from "../../model/types";
import type { WireQuery } from "../types";

/** Which members a viewer may see in a drill; the server's answer for sensitive members. */
export type Readable = (member: string, def: DimensionDef) => boolean;

/** A field Breakdown may offer: not time (that is Over time), not hidden, not marked `drill: false`. */
const offerable = (def: DimensionDef) =>
	def.kind !== "time" &&
	def.kind !== "number" &&
	!(def.kind === "expr" && def.type === "number") &&
	def.hidden !== true &&
	def.drill !== false;

/** A source's own dimensions and those of its one-row joins, as member ids, in the model's order. */
function listed(model: Model, source: string, def: SourceDef): string[] {
	const own = Object.entries(def.dimensions)
		.filter(([, d]) => offerable(d))
		.map(([name]) => `${source}.${name}`);
	const joined = Object.entries(def.joins ?? {}).flatMap(([join, j]) => {
		const target = model.sources[j.to];
		if (j.relationship === "one_to_many" || target === undefined || target.drill === false)
			return [];
		return Object.entries(target.dimensions)
			.filter(([, d]) => offerable(d))
			.map(([name]) => `${source}.${join}.${name}`);
	});
	return [...own, ...joined];
}

/** The members one `prefer` entry names: a dimension, `join.dimension`, or a join's every field. */
function preferred(source: string, entry: string, all: readonly string[]): string[] {
	const exact = `${source}.${entry}`;
	if (all.includes(exact)) return [exact];
	return all.filter((id) => id.startsWith(`${exact}.`));
}

/**
 * Every field a drill into `source` may break down by, in the model's preferred order
 * (`drill.prefer`), then as the model lists them. None for a source marked `drill: false`.
 */
export function drillMembers(model: Model, source: string, readable: Readable): string[] {
	const def = model.sources[source];
	if (def === undefined || def.drill === false) return [];
	const all = listed(model, source, def).filter((id) => {
		const resolved = resolveDimension(model, source, id);
		return resolved !== undefined && readable(id, resolved.dimension);
	});
	const first = (def.drill?.prefer ?? []).flatMap((entry) => preferred(source, entry, all));
	return [...new Set([...first, ...all])];
}

/** The fields Breakdown offers at a step: every drill field but those the tile or path group by. */
export function offeredMembers(
	model: Model,
	query: WireQuery,
	taken: readonly string[],
	readable: Readable,
): string[] {
	const grouped = new Set([...(query.dimensions ?? []).map((d) => d.member), ...taken]);
	return drillMembers(model, query.source, readable).filter((id) => !grouped.has(id));
}

/** The time field Over time uses: the tile's own, else the source's default, else its first. */
export function trendDimension(model: Model, query: WireQuery): string | undefined {
	if (query.time !== undefined) return query.time.dimension;
	const def = model.sources[query.source];
	if (def === undefined || def.drill === false) return undefined;
	const name = def.time ?? Object.entries(def.dimensions).find(([, d]) => d.kind === "time")?.[0];
	return name === undefined ? undefined : `${query.source}.${name}`;
}
