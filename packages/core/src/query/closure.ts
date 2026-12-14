import {
	isDrillField,
	memberIdOf,
	ownEntry,
	parseMemberId,
	type ResolvedDimension,
	resolveDimension,
	resolveMeasure,
	shownAsMember,
	sourceOf,
} from "../model/member";
import { sensitiveNames } from "../model/sensitive";
import type { MeasureDef, MemberMeta, Model, ParamDefs } from "../model/types";
import { didYouMean } from "../model/validate/fields";
import type { Issue, SourceName } from "../types/primitives";
import { derivedIssues } from "./derived-rules";
import type { WireFilter } from "./filter";
import { formulaRefs } from "./formulas";
import type { Params, WireQuery } from "./types";

/**
 * Everything a query reads that a viewer must be allowed to read: each source and each member,
 * by id. A member reached through a join counts as the joined source's own member, since that
 * is what a grant names. Members only a model's own filters read (a measure's `where`) are not
 * listed: they are the host's, not the viewer's.
 *
 * `joined` is what the query's `ref` dimensions read on the sources they join: each such
 * source, and each field the model declares on a ref's label column there. A `ref` is a field
 * of its own source and a grant on it is asked by its own id, so these are not in `sources` and
 * `members`; a host that asks about every read (`access.everyRead`) is asked about them too, as
 * for a field named through the join.
 */
export type Closure = {
	sources: SourceName[];
	members: string[];
	joined: { sources: SourceName[]; members: string[] };
};

/** Which members a typo may be offered as: those the asker may read. None unless the caller says. */
export type Offer = (memberId: string) => boolean;

type Walk = {
	model: Model;
	sources: Set<SourceName>;
	members: Set<string>;
	joined: { sources: Set<SourceName>; members: Set<string> };
	issues: Issue[];
	offer: Offer;
};

function issue(w: Walk, message: string, path: readonly (string | number)[]): void {
	w.issues.push({ code: "QUERY_INVALID", message, path });
}

/**
 * The member a mistyped id most likely meant, among the source's own members of that kind that
 * the model shows (never a hidden or sensitive one) and the asker may read (`offer`): a typo
 * never names a member the asker could not see.
 */
function shownMeant(
	w: Walk,
	id: string,
	source: string,
	defs: Readonly<Record<string, MemberMeta>> = {},
) {
	const sensitive = sensitiveNames(w.model, source);
	const shown = Object.entries(defs).filter(
		([name, d]) => d.hidden !== true && !sensitive.has(name) && w.offer(`${source}.${name}`),
	);
	return didYouMean(
		id,
		shown.map(([name]) => `${source}.${name}`),
	);
}

/**
 * What a `ref` reads on the source it joins: that source, and each field the model declares on
 * its label column there, by that source's own id.
 */
function refReads(w: Walk, resolved: ResolvedDimension): void {
	const { dimension: dim } = resolved;
	if (dim.kind !== "ref") return;
	const join = ownEntry(sourceOf(w.model, resolved.source)?.joins, dim.join);
	const target = join === undefined ? undefined : sourceOf(w.model, join.to);
	if (join === undefined || target === undefined) return;
	w.joined.sources.add(join.to);
	for (const [name, d] of Object.entries(target.dimensions))
		if (!isDrillField(name) && "column" in d && d.column === dim.label)
			w.joined.members.add(memberIdOf(join.to, name));
}

function recordDimension(w: Walk, resolved: ResolvedDimension, name: string) {
	for (const parent of resolved.via ?? []) w.sources.add(parent);
	w.sources.add(resolved.source);
	w.members.add(memberIdOf(resolved.source, name));
}
function dimension(w: Walk, source: string, id: string, path: readonly (string | number)[]) {
	const resolved = resolveDimension(w.model, source, id);
	if (resolved === undefined) {
		const near = shownMeant(w, id, source, sourceOf(w.model, source)?.dimensions);
		issue(w, `"${id}" is not a dimension of "${source}".${near}`, path);
		return resolved;
	}
	const name = parseMemberId(id)?.name ?? id;
	recordDimension(w, resolved, name);
	refReads(w, resolved);
	// A dimension shown as another reads that one too (its names), on its own source or one join
	// away: whoever may not read the names may not read the dimension.
	const shownId = shownAsMember(w.model, source, id);
	const shown = shownId === undefined ? undefined : resolveDimension(w.model, source, shownId);
	const shownName = parseMemberId(shownId ?? "")?.name;
	if (shown !== undefined && shownName !== undefined) recordDimension(w, shown, shownName);
	return resolved;
}

/** Each value given is a parameter `defs` declares, of its type. */
function paramIssues(
	w: Walk,
	of: string,
	given: { defs: ParamDefs | undefined; params: Params | undefined },
	path: readonly (string | number)[],
): void {
	const { defs } = given;
	for (const [key, value] of Object.entries(given.params ?? {})) {
		const type = defs !== undefined && Object.hasOwn(defs, key) ? defs[key] : undefined;
		if (type === undefined) issue(w, `${of} takes no parameter "${key}".`, [...path, key]);
		else if (typeof value !== type)
			issue(w, `${of}'s parameter "${key}" is a ${type}.`, [...path, key]);
	}
}

function measure(
	w: Walk,
	source: string,
	entry: { measure: string; params?: Params },
	path: readonly (string | number)[],
): void {
	const id = entry.measure;
	const def = resolveMeasure(w.model, source, id);
	if (def === undefined) {
		const near = shownMeant(w, id, source, sourceOf(w.model, source)?.measures);
		issue(w, `"${id}" is not a measure of "${source}".${near}`, [...path, "measure"]);
		return;
	}
	paramIssues(w, `"${id}"`, { defs: def.params, params: entry.params }, [...path, "params"]);
	w.members.add(id);
	if (def.kind === "ratio") for (const name of operands(def)) w.members.add(`${source}.${name}`);
}

function operands(def: Extract<MeasureDef, { kind: "ratio" }>): string[] {
	return [def.numerator, def.denominator];
}

/** A `some` or `none` node reads the child source through a one-to-many join. */
function childFilter(
	w: Walk,
	source: string,
	node: { join: string; where: WireFilter },
	path: readonly (string | number)[],
): void {
	const target = ownEntry(sourceOf(w.model, source)?.joins, node.join);
	if (target?.relationship !== "one_to_many") {
		issue(w, `"${node.join}" is not a one-to-many join of "${source}".`, path);
		return;
	}
	w.sources.add(target.to);
	filter(w, target.to, node.where, [...path, "where"]);
}

function filter(
	w: Walk,
	source: string,
	node: WireFilter,
	path: readonly (string | number)[],
): void {
	if ("all" in node)
		for (const [i, n] of node.all.entries()) filter(w, source, n, [...path, "all", i]);
	else if ("any" in node)
		for (const [i, n] of node.any.entries()) filter(w, source, n, [...path, "any", i]);
	else if ("not" in node) filter(w, source, node.not, [...path, "not"]);
	else if ("some" in node) childFilter(w, source, node.some, [...path, "some"]);
	else if ("none" in node) childFilter(w, source, node.none, [...path, "none"]);
	else dimension(w, source, node.member, [...path, "member"]);
}

/** A dimension's ranking names a measure or calc of the query. */
function rankings(w: Walk, query: WireQuery, known: ReadonlySet<string>): void {
	for (const [i, d] of (query.dimensions ?? []).entries()) {
		const by = d.rankBy?.by;
		if (by !== undefined && !known.has(by))
			issue(w, `The ranking refers to "${by}", which the query does not have.`, [
				"dimensions",
				i,
				"rankBy",
			]);
	}
}

/** Every alias a calc, an order entry or a ranking may name must be a line of the query. */
function aliases(w: Walk, query: WireQuery): void {
	const known = new Set<string>([
		...query.measures.map((m) => m.id),
		...(query.dimensions ?? []).map((d) => d.id),
	]);
	for (const [i, c] of (query.calc ?? []).entries()) {
		for (const { ref } of formulaRefs(c.formula))
			if (!known.has(ref))
				issue(w, `The calc refers to "${ref}", which the query does not have.`, ["calc", i]);
		known.add(c.id);
	}
	for (const [i, o] of (query.order ?? []).entries())
		if (!known.has(o.by))
			issue(w, `The order refers to "${o.by}", which the query does not have.`, ["order", i]);
	rankings(w, query, known);
}

/** The query's time axis, when it has one: a dimension of the source, and a time one. */
function timeAxis(w: Walk, source: string, query: WireQuery): void {
	if (query.time === undefined) return;
	const time = dimension(w, source, query.time.dimension, ["time", "dimension"]);
	if (time !== undefined && time.dimension.kind !== "time")
		issue(w, `"${query.time.dimension}" is not a time dimension.`, ["time", "dimension"]);
}

/**
 * The closure of a query, and every reference in it that does not resolve. A mistyped member is
 * offered its nearest name only among members `offer` allows: none by default.
 */
export function queryClosure(
	model: Model,
	query: WireQuery,
	offer: Offer = () => false,
): Closure & { issues: Issue[] } {
	const w: Walk = {
		model,
		sources: new Set(),
		members: new Set(),
		joined: { sources: new Set(), members: new Set() },
		issues: [],
		offer,
	};
	const { source } = query;
	// Only a source the model declares: `constructor` names nothing here, though every object has one.
	if (sourceOf(model, source) === undefined) {
		issue(w, `There is no source "${source}".`, ["source"]);
		return { sources: [], members: [], joined: { sources: [], members: [] }, issues: w.issues };
	}
	w.sources.add(source);
	for (const [i, m] of query.measures.entries()) {
		measure(w, source, m, ["measures", i]);
		if (m.filter !== undefined) filter(w, source, m.filter, ["measures", i, "filter"]);
	}
	for (const [i, d] of (query.dimensions ?? []).entries()) {
		const found = dimension(w, source, d.member, ["dimensions", i, "member"]);
		if (found !== undefined)
			paramIssues(w, `"${d.member}"`, { defs: found.dimension.params, params: d.params }, [
				"dimensions",
				i,
				"params",
			]);
	}
	paramIssues(w, `"${source}"`, { defs: sourceOf(model, source)?.params, params: query.params }, [
		"params",
	]);
	if (query.filters !== undefined) filter(w, source, query.filters, ["filters"]);
	timeAxis(w, source, query);
	aliases(w, query);
	w.issues.push(...derivedIssues(model, query));
	return {
		sources: [...w.sources].toSorted(),
		members: [...w.members].toSorted(),
		joined: {
			sources: [...w.joined.sources].toSorted(),
			members: [...w.joined.members].toSorted(),
		},
		issues: w.issues,
	};
}
