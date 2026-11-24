import type { DimensionDef, MeasureDef, Model, SourceDef } from "./types";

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
 * The entry a name from outside the model names in one of its maps: only the map's own, so
 * `toString`, `constructor` or `__proto__` never reads what every object inherits.
 */
export function ownEntry<T>(map: Readonly<Record<string, T>> | undefined, name: string) {
	return map !== undefined && Object.hasOwn(map, name) ? map[name] : undefined;
}

/** The source a name from outside the model names; none for a name the model does not have. */
export const sourceOf = (model: Model, name: string): SourceDef | undefined =>
	ownEntry(model.sources, name);

export type ResolvedDimension = { source: string; join?: string; dimension: DimensionDef };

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
	const def = ownEntry(sourceOf(model, source)?.joins, join);
	if (def === undefined || def.relationship === "one_to_many") return undefined;
	const dimension = ownEntry(sourceOf(model, def.to)?.dimensions, name);
	return dimension === undefined ? undefined : { source: def.to, join, dimension };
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
 * to twelve that are neither hidden, sensitive nor `drill: false`: its text fields, then its
 * time field, then numbers and booleans, each in the model's order. The same rule serves the
 * records endpoint and a drill's Items.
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
	const shown = Object.entries(def.dimensions)
		// `dd_` fields are a drill's own (`drillModel`), never a default column.
		.filter(([n]) => !n.startsWith("dd_") && n !== named)
		.filter(([, d]) => d.hidden !== true && d.sensitive !== true && d.drill !== false)
		.filter(([n, d]) => d.kind !== "time" || n === time)
		.toSorted((a, b) => rank(a) - rank(b))
		.map(([n]) => n);
	return lead(shown.slice(0, DEFAULT_RECORD_COLUMNS - (named === undefined ? 0 : 1)));
}

/**
 * Whether a measure's values add up across groups: the model merges it by a sum. The model
 * check holds a merge to the measure's kind, so this is true only of a count or a sum.
 */
export const mergesBySum = (def: MeasureDef): boolean => def.merge === "sum";
