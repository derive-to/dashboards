import type { DimensionDef, JoinDef, MeasureDef, Model, SourceDef } from "./types";

/** A member id: `source.name` for an own member, `source.join.name` through a named join or path. */
export type MemberRef = { source: string; join?: string; name: string };

/** The one place member ids are parsed. Undefined for anything else, never a guess. */
export function parseMemberId(id: string): MemberRef | undefined {
	const parts = id.split(".");
	if (parts.some((part) => part === "")) return undefined;
	const [source, second, third, ...rest] = parts;
	if (source === undefined || second === undefined || rest.length > 0) return undefined;
	return third === undefined ? { source, name: second } : { source, join: second, name: third };
}

/** The id of a source's own member: the one place a member id is written from its parts. */
export const memberIdOf = (source: string, name: string): string => `${source}.${name}`;

/**
 * Whether a member id is on `source`: it starts with the source's name and a point. It says
 * nothing of whether the member exists; it only spares parsing an id that cannot be the
 * source's, where one is sought among many.
 */
export const isOnSource = (id: string, source: string): boolean =>
	id.startsWith(source) && id.charAt(source.length) === ".";

/**
 * The start of every name the library gives a field it adds for a drill (`drillModel`). A
 * model's own members never start so (the model check refuses one), so a name tells whose it is.
 */
export const DRILL_FIELD_PREFIX = "dd_";

/** Whether a member's name is one of a drill's own fields, never the host's. */
export const isDrillField = (name: string): boolean => name.startsWith(DRILL_FIELD_PREFIX);

/**
 * The entry a name from outside the model names in one of its maps: only the map's own, so
 * `toString`, `constructor` or `__proto__` never reads what every object inherits.
 */
export function ownEntry<T>(map: Readonly<Record<string, T>> | undefined, name: string) {
	return map !== undefined && Object.hasOwn(map, name) ? map[name] : undefined;
}

/** The source a name from outside the model names; none for a name the model does not have. */
export const sourceOf = (model: Model, name: string): SourceDef | undefined =>
	ownEntry(model.sources, name);

export type ResolvedDimension = {
	source: string;
	join?: string;
	via?: readonly string[];
	dimension: DimensionDef;
};

export function groupingJoins(sources: Model["sources"], source: string) {
	const root = ownEntry(sources, source);
	const entries = [...Object.entries(root?.joins ?? {}), ...Object.entries(root?.paths ?? {})];
	return entries.filter(([name]) => joinSteps(sources, source, name) !== undefined);
}

function toOne(join: JoinDef | undefined): join is JoinDef {
	return join?.relationship === "many_to_one" || join?.relationship === "one_to_one";
}

export function joinSteps(
	sources: Model["sources"],
	source: string,
	name: string,
): JoinDef[] | undefined {
	let current = ownEntry(sources, source);
	const path = ownEntry(current?.paths, name);
	const steps: JoinDef[] = [];
	for (const key of path?.via ?? [name]) {
		if (typeof key !== "string") return undefined;
		const join = ownEntry(current?.joins, key);
		if (!toOne(join)) return undefined;
		steps.push(join);
		current = ownEntry(sources, join.to);
	}
	return current && steps.length > 0 ? steps : undefined;
}

function ownDimension(model: Model, source: string, name: string): ResolvedDimension | undefined {
	const dimension = ownEntry(sourceOf(model, source)?.dimensions, name);
	return dimension === undefined ? undefined : { source, dimension };
}

function joinedDimension(
	model: Model,
	source: string,
	join: string,
	name: string,
): ResolvedDimension | undefined {
	const steps = joinSteps(model.sources, source, join) ?? [];
	const def = steps.at(-1);
	if (!def) return undefined;
	const dimension = ownEntry(sourceOf(model, def.to)?.dimensions, name);
	if (!dimension) return undefined;
	const via = steps.slice(0, -1).map((j) => j.to);
	return { source: def.to, join, dimension, ...(via.length > 0 ? { via } : {}) };
}

/** The type of value a dimension holds: what a filter on it compares and a column of it is. */
export type DimensionValueType = "string" | "number" | "boolean" | "time";

/**
 * The type of value a dimension holds, the one owner of it: a number, a boolean or a time as
 * declared, an expression as its `type`, and text for the rest (a string, a ref to a joined
 * label, a bucket's labels).
 */
export function dimensionValueType(def: DimensionDef): DimensionValueType {
	if (def.kind === "number" || def.kind === "boolean" || def.kind === "time") return def.kind;
	if (def.kind === "expr") return def.type;
	return "string";
}

/**
 * The dimension a member id names, seen from `sourceName`: own, or a join or path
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

/**
 * The member that names a dimension's values, for a string dimension `shownAs` another: the
 * same path, ending in the other's name ("task.projectId" shown as "task.project"), or a
 * dimension one join away ("session.planId" shown as "plan.name" is "session.plan.name"). A
 * member id reaches one join at most, so a name one join away names only the source's own
 * dimension: one reached through a join itself has no name to show. None for any other dimension.
 */
export function shownAsMember(model: Model, source: string, member: string): string | undefined {
	const def = resolveDimension(model, source, member)?.dimension;
	if (def?.kind !== "string" || def.shownAs === undefined) return undefined;
	if (!def.shownAs.includes("."))
		return `${member.slice(0, member.lastIndexOf("."))}.${def.shownAs}`;
	return parseMemberId(member)?.join === undefined ? `${source}.${def.shownAs}` : undefined;
}

/** The measure a member id names. Measures are always the source's own. */
export function resolveMeasure(
	model: Model,
	sourceName: string,
	id: string,
): MeasureDef | undefined {
	const ref = parseMemberId(id);
	if (ref === undefined || ref.source !== sourceName || ref.join !== undefined) return undefined;
	return ownEntry(sourceOf(model, sourceName)?.measures, ref.name);
}

/**
 * Whether a measure's values add up across groups: the model merges it by a sum. The model
 * check holds a merge to the measure's kind, so this is true only of a count or a sum.
 */
export const mergesBySum = (def: MeasureDef): boolean => def.merge === "sum";
