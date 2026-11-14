import { parseMemberId, resolveDimension } from "../../model/member";
import type { DimensionDef, Model, SourceDef } from "../../model/types";
import type { WireFilter } from "../filter";
import type { WireQuery } from "../types";

/** Which members a viewer may see in a drill; the server's answer for sensitive members. */
export type Readable = (member: string, def: DimensionDef) => boolean;

/** A field a drill may read at all: not hidden, not sensitive, not marked `drill: false`. */
const open = (def: DimensionDef) =>
	def.hidden !== true && def.sensitive !== true && def.drill !== false;

/**
 * A field with a known, small set of values (Rules, section 6): declared `values`, a ref, a
 * true-or-false field, or buckets. Free text, ids, numbers and times are not, unless preferred.
 */
const small = (def: DimensionDef) =>
	def.kind === "ref" ||
	def.kind === "bucket" ||
	def.kind === "boolean" ||
	(def.kind === "expr" && def.type === "boolean") ||
	(def.kind === "string" && Array.isArray(def.values));

/** A field Breakdown may group by when preferred: anything but a time or a raw number. */
const groupable = (def: DimensionDef) =>
	def.kind !== "time" && def.kind !== "number" && !(def.kind === "expr" && def.type === "number");

/** A source's own dimensions and those of its one-row joins, as member ids, in the model's order. */
function listed(model: Model, source: string, def: SourceDef): string[] {
	const own = Object.keys(def.dimensions).map((name) => `${source}.${name}`);
	const joined = Object.entries(def.joins ?? {}).flatMap(([join, j]) => {
		const target = model.sources[j.to];
		if (j.relationship === "one_to_many" || target === undefined || target.drill === false)
			return [];
		return Object.keys(target.dimensions).map((name) => `${source}.${join}.${name}`);
	});
	return [...own, ...joined];
}

/** The members one `prefer` entry names: a dimension, `join.dimension`, or a join's every field. */
function preferred(source: string, entry: string, all: readonly string[]): string[] {
	const exact = `${source}.${entry}`;
	if (all.includes(exact)) return [exact];
	return all.filter((id) => parseMemberId(id)?.join === entry);
}

/** Every field of `source` a drill may step on: open, groupable and readable, in the model's order. */
export function drillableMembers(model: Model, source: string, readable: Readable): string[] {
	const def = model.sources[source];
	if (def === undefined || def.drill === false) return [];
	return listed(model, source, def).filter((id) => {
		const d = resolveDimension(model, source, id)?.dimension;
		return d !== undefined && open(d) && groupable(d) && readable(id, d);
	});
}

/**
 * Every field a drill into `source` may break down by: the model's preferred ones first
 * (`drill.prefer`), then those with a known small set of values, in the model's order. Never a
 * hidden, sensitive or `drill: false` field; none at all for a source marked `drill: false`.
 */
export function drillMembers(model: Model, source: string, readable: Readable): string[] {
	const def = model.sources[source];
	if (def === undefined || def.drill === false) return [];
	const fit = listed(model, source, def).flatMap((id) => {
		const resolved = resolveDimension(model, source, id);
		if (resolved === undefined) return [];
		const d = resolved.dimension;
		return open(d) && groupable(d) && readable(id, d) ? [{ id, small: small(d) }] : [];
	});
	const all = fit.map((f) => f.id);
	const first = (def.drill?.prefer ?? []).flatMap((entry) => preferred(source, entry, all));
	const chosen = [...new Set([...first, ...fit.filter((f) => f.small).map((f) => f.id)])];
	// No hint and no small field: the source's own fields it may group by, but its key and join
	// keys (an id per row breaks nothing down). It works with no setup; drill.prefer narrows it.
	return chosen.length > 0 ? chosen : all.filter((id) => plainField(def, source, id));
}

/** A source's own field that is not its key or a join's key column: one value per row, or an id. */
function plainField(def: SourceDef, source: string, id: string): boolean {
	const ref = parseMemberId(id);
	if (ref?.source !== source || ref.join !== undefined) return false;
	const d = def.dimensions[ref.name];
	const column = d !== undefined && "column" in d ? d.column : undefined;
	const joins = Object.values(def.joins ?? {}).flatMap((j) => j.on.map(([own]) => own));
	return column === undefined || !(def.key.includes(column) || joins.includes(column));
}

/** The fields a measure's own `where` fixes to one value: every row it counts has the same one. */
function fixedByWhere(where: WireFilter | undefined): string[] {
	if (where === undefined) return [];
	if ("all" in where) return where.all.flatMap((f) => fixedByWhere(f));
	return "member" in where &&
		"values" in where &&
		where.op === "equals" &&
		where.values.length === 1
		? [where.member]
		: [];
}

/**
 * The fields Breakdown offers at a step: every drill field but those the path fixes or the line's
 * measure fixes. A field the tile groups by is offered where the path does not fix it (its total,
 * a number tile's root), so a total breaks down by the tile's own groups. Under Other, the field Other was cut on comes first:
 * breaking it down again shows the long tail.
 */
export function offeredMembers(
	model: Model,
	query: WireQuery,
	path: { fixed: readonly string[]; other: readonly string[]; where?: WireFilter | undefined },
	readable: Readable,
): string[] {
	const taken = new Set([...path.fixed, ...fixedByWhere(path.where)]);
	const all = drillMembers(model, query.source, readable);
	const tail = path.other.filter((m) => all.includes(m) || taken.has(m));
	return [...new Set([...tail, ...all.filter((id) => !taken.has(id))])];
}

/**
 * The time field Over time uses: the tile's own, else the source's default, else its first. A
 * field the tile does not group by must be one a drill may read; else there is none.
 */
export function trendDimension(model: Model, query: WireQuery): string | undefined {
	if (query.time !== undefined) return query.time.dimension;
	const def = model.sources[query.source];
	if (def === undefined || def.drill === false) return undefined;
	const usable = (name: string) => {
		const d = def.dimensions[name];
		return d !== undefined && d.kind === "time" && open(d);
	};
	const name =
		def.time !== undefined && usable(def.time)
			? def.time
			: Object.keys(def.dimensions).find((n) => usable(n));
	return name === undefined ? undefined : `${query.source}.${name}`;
}
