import { EngineError } from "../../error/refusal";
import type { Model } from "../../model/types";
import type { Primitive } from "../../types/primitives";
import type { WireFilter } from "../filter";
import type { WireQuery } from "../types";
import { drillableMembers, type Readable } from "./fields";
import { aroundCalcs } from "./scopes";
import { stepMembers } from "./steps";
import { type DrillClock, drilledTime } from "./time";
import { type Drill, type DrillStep, MAX_DRILL_STEPS } from "./types";

export type DrillInput = {
	model: Model;
	/** The tile's query as composed: its filters, picks and range already in it. */
	query: WireQuery;
	drill: Drill;
	readable: Readable;
	clock: DrillClock;
	/** A group comparison reads every line together. */
	comparison?: true;
};

const refuse = (message: string): never => {
	throw new EngineError("SELECTION_INVALID", message);
};

/** One field at one value; no value is the rows where it is not set. */
function equalsLeaf(member: string, value: Primitive): WireFilter {
	return value === null
		? { member, op: "notSet", values: [] }
		: { member, op: "equals", values: [value] };
}

/** The rows in none of the kept groups. */
export function otherFilter(other: Extract<DrillStep, { other: unknown }>["other"]): WireFilter {
	const groups = other.kept.map((tuple): WireFilter => {
		if (tuple.length !== other.members.length) refuse("A kept group has one value per field.");
		return { all: other.members.map((member, i) => equalsLeaf(member, tuple[i] ?? null)) };
	});
	return { not: { any: groups } };
}

/** Every field the tile groups by, and every field of its source a drill may step on. */
function allowedMembers(input: DrillInput): Set<string> {
	const grouped = (input.query.dimensions ?? []).map((d) => d.member);
	return new Set([
		...grouped,
		...drillableMembers(input.model, input.query.source, input.readable),
	]);
}

/** The filter one step adds; a field the tile neither groups by nor can be broken down by is refused. */
function stepFilter(step: DrillStep, allowed: ReadonlySet<string>): WireFilter | undefined {
	if ("bucket" in step) return undefined;
	const members = stepMembers(step);
	if (members.length === 0) refuse("A step names at least one field.");
	const bad = members.find((m) => !allowed.has(m));
	if (bad !== undefined) refuse(`"${bad}" is not a field this tile can be drilled by.`);
	if ("group" in step) return { all: step.group.map((g) => equalsLeaf(g.member, g.value)) };
	if ("search" in step)
		return { member: step.search.member, op: "contains", values: [step.search.text] };
	return otherFilter(step.other);
}

/** The line a drill reads: `m1` and the like; one line's tile needs none named. */
function checkLine(query: WireQuery, drill: Drill): void {
	const calc = query.calc ?? [];
	const known: string[] = [...query.measures.map((m) => m.id), ...calc.map((c) => c.id)];
	if (drill.measure === undefined && query.measures.length + calc.length > 1)
		refuse("This tile has more than one line: name the one clicked (measure).");
	if (drill.measure !== undefined && !known.includes(drill.measure))
		refuse(`The tile has no line "${drill.measure}" to drill.`);
}

/** The query's own parameters, kept as they are: a drill narrows the rows, not what they mean. */
const paramsOf = (query: WireQuery) => (query.params === undefined ? {} : { params: query.params });

/**
 * The rows behind a drill, as a query with no grouping: the tile's own query (its filters,
 * picks, range and measures) with each step's values ANDed on as filters and its time windows
 * narrowing the range. The lock, required filters, tenancy and row rules travel apart, as for
 * the tile. A calc that reads around its row (a total, a bucket, the period before) is left
 * out: on rows with no grouping it would read the wrong scope. The server evaluates it from
 * each scope's own read (`drillScopes`).
 */
export function composeDrill(input: DrillInput): WireQuery {
	const { query, drill } = input;
	if (drill.steps.length > MAX_DRILL_STEPS) refuse(`A path is at most ${MAX_DRILL_STEPS} steps.`);
	const allowed = allowedMembers(input);
	const added = drill.steps.flatMap((step) => stepFilter(step, allowed) ?? []);
	const parts = [...(query.filters === undefined ? [] : [query.filters]), ...added];
	const [only, ...more] = parts;
	const around = aroundCalcs(query);
	const calc = (query.calc ?? []).filter((c) => !around.has(c.id));
	if (!input.comparison || drill.measure !== undefined) checkLine(query, drill);
	const time = drilledTime(input.model, query, drill.steps, input.clock);
	return {
		kind: query.kind,
		source: query.source,
		measures: query.measures,
		...(calc.length === 0 ? {} : { calc }),
		...(only === undefined ? {} : { filters: more.length === 0 ? only : { all: parts } }),
		...(time === undefined ? {} : { time }),
		...paramsOf(query),
	};
}
