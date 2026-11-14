import { EngineError } from "../../error/refusal";
import type { Model } from "../../model/types";
import type { Primitive } from "../../types/primitives";
import type { WireFilter } from "../filter";
import { formulaRefs } from "../formulas";
import type { WireQuery } from "../types";
import { drillMembers, type Readable } from "./fields";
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
};

const refuse = (message: string): never => {
	throw new EngineError("SELECTION_INVALID", message);
};

/** One field at one value; no value is the rows where it is not set. */
export function equalsLeaf(member: string, value: Primitive): WireFilter {
	return value === null
		? { member, op: "notSet", values: [] }
		: { member, op: "equals", values: [value] };
}

/** The rows in none of the kept groups. */
function otherFilter(other: Extract<DrillStep, { other: unknown }>["other"]): WireFilter {
	const groups = other.kept.map((tuple): WireFilter => {
		if (tuple.length !== other.members.length) refuse("A kept group has one value per field.");
		return { all: other.members.map((member, i) => equalsLeaf(member, tuple[i] ?? null)) };
	});
	return { not: { any: groups } };
}

/** Every field the tile groups by, and every field its source can be broken down by. */
function allowedMembers(input: DrillInput): Set<string> {
	const grouped = (input.query.dimensions ?? []).map((d) => d.member);
	return new Set([...grouped, ...drillMembers(input.model, input.query.source, input.readable)]);
}

/** The filter one step adds; a field the tile neither groups by nor can be broken down by is refused. */
function stepFilter(step: DrillStep, allowed: ReadonlySet<string>): WireFilter | undefined {
	if ("bucket" in step) return undefined;
	const members = stepMembers(step);
	if (members.length === 0) refuse("A step names at least one field.");
	const bad = members.find((m) => !allowed.has(m));
	if (bad !== undefined) refuse(`"${bad}" is not a field this tile can be drilled by.`);
	if ("group" in step) return { all: step.group.map((g) => equalsLeaf(g.member, g.value)) };
	return otherFilter(step.other);
}

/** The line a drill reads: `m1` and the like; one line's tile needs none named. */
function checkLine(query: WireQuery, calc: WireQuery["calc"], drill: Drill): void {
	const known: string[] = [...query.measures.map((m) => m.id), ...(calc ?? []).map((c) => c.id)];
	if (drill.measure === undefined && query.measures.length + (query.calc ?? []).length > 1)
		refuse("This tile has more than one line: name the one clicked (measure).");
	if (drill.measure !== undefined && !known.includes(drill.measure))
		refuse(`The tile has no line "${drill.measure}" to drill.`);
}

/**
 * The rows behind a drill, as a query with no grouping: the tile's own query (its filters,
 * picks, range and measures) with each step's values ANDed on as filters and its time windows
 * narrowing the range. The lock, required filters, tenancy and row rules travel apart, as for
 * the tile. A comparison period is not drilled, so the calcs that read one are left out.
 */
export function composeDrill(input: DrillInput): WireQuery {
	const { query, drill } = input;
	if (drill.steps.length > MAX_DRILL_STEPS) refuse(`A path is at most ${MAX_DRILL_STEPS} steps.`);
	const allowed = allowedMembers(input);
	const added = drill.steps.flatMap((step) => stepFilter(step, allowed) ?? []);
	const parts = [...(query.filters === undefined ? [] : [query.filters]), ...added];
	const [only, ...more] = parts;
	const calc = (query.calc ?? []).filter(
		(c) => !formulaRefs(c.formula).some((r) => r.of === "previous"),
	);
	checkLine(query, calc, drill);
	const time = drilledTime(input.model, query, drill.steps, input.clock);
	return {
		kind: query.kind,
		source: query.source,
		measures: query.measures,
		...(calc.length === 0 ? {} : { calc }),
		...(only === undefined ? {} : { filters: more.length === 0 ? only : { all: parts } }),
		...(time === undefined ? {} : { time }),
	};
}
