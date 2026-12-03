import type { Model, SourceDef } from "../model/types";
import { drillModel } from "../query/drill/internal";
import type { WireFilter } from "../query/filter";
import type { WireQuery } from "../query/types";
import { deriveModel } from "./dataset-model";

// The reads a drill sends, on the kit's dataset: more `where` on a tile's own query, over the
// model a drill reads (`drillModel`), so a host's layer sees the drill's own `dd_` fields (the
// row count, a measure's column as text, "operand is set", a ratio's numerator flag, a sum's
// least value) exactly as a drill asks for them. A distinct count's values are listed by a
// dimension the model declares on its column, never by a field of the drill's own alone.

/** The kit's model with one ratio, so a drill of a ratio has a numerator flag to read. */
function withRatio(model: Model): Model {
	const job = model.sources.job;
	if (job === undefined) throw new Error("The kit's model has a job source.");
	const measures: SourceDef["measures"] = {
		...job.measures,
		done: {
			kind: "count",
			where: { member: "job.status", op: "equals", values: ["done"] },
			merge: "sum",
		},
		doneShare: { kind: "ratio", numerator: "done", denominator: "count", merge: "none" },
	};
	return { ...model, sources: { ...model.sources, job: { ...job, measures } } };
}

/** One more dimension on a source of the model. */
function withDimension(model: Model, source: string, added: SourceDef["dimensions"]): Model {
	const def = model.sources[source];
	if (def === undefined) throw new Error(`The kit's model has a ${source} source.`);
	const dimensions = { ...def.dimensions, ...added };
	return { ...model, sources: { ...model.sources, [source]: { ...def, dimensions } } };
}

/**
 * The kit's model with a dimension on each column a distinct count reads: a drill lists a
 * count's different values only by a field the model itself declares on that column.
 */
function withCounted(model: Model): Model {
	const viewer = { viewer: { kind: "string", column: "viewer", collation: "binary" } } as const;
	const thread = { thread: { kind: "string", column: "thread_id", collation: "binary" } } as const;
	return withDimension(withDimension(model, "view", viewer), "comment", thread);
}

/** The model every drill case reads: the kit's, with a ratio and those dimensions, widened as a drill widens it. */
export const DRILL_MODEL: Model = drillModel(withCounted(withRatio(deriveModel)));

const q = (source: string, measures: readonly string[], more: Partial<WireQuery> = {}) => ({
	kind: "aggregate" as const,
	source,
	measures: measures.map((measure, i) => ({ id: `m${i + 1}` as const, measure })),
	...more,
});

const by = (member: string) => ({ dimensions: [{ id: "d1" as const, member }] });
const isTrue = (member: string): WireFilter => ({ member, op: "equals", values: [true] });
const isSet = (member: string): WireFilter => ({ member, op: "set", values: [] });
const ranked = {
	order: [
		{ by: "m1" as const, dir: "desc" as const },
		{ by: "d1" as const, dir: "asc" as const },
	],
};

/** A step on one field: equal to a value, or not set for the empty value. */
const step = (member: string, value: string | null): WireFilter =>
	value === null ? { member, op: "notSet", values: [] } : { member, op: "equals", values: [value] };

/** Other of a limit: the rows in none of the groups it kept. */
const other = (member: string, kept: readonly (string | null)[]): WireFilter => ({
	not: { any: kept.map((v) => ({ all: [step(member, v)] })) },
});

/** The drill reads by name. */
export const DRILL_QUERIES: Readonly<Record<string, WireQuery>> = {
	"drill: a measure's own where is the population": q(
		"comment",
		["comment.openThreads", "comment.dd_rows"],
		{
			...by("comment.artifact.kind"),
			filters: {
				all: [step("comment.state", "open"), isTrue("comment.dd_set_openThreads")],
			},
		},
	),
	"drill: Other of a limit, with a kept empty value, through a join": q(
		"job",
		["job.dd_rows", "job.spend"],
		{ ...by("job.status"), filters: other("job.agent.name", [null, "Builder"]) },
	),
	"drill: Other of a limit, the empty value in it": q("job", ["job.count"], {
		...by("job.agent.name"),
		filters: other("job.kind", ["ask"]),
	}),
	"drill: a ratio's items, flagged by its numerator": q("job", ["job.dd_rows"], {
		...by("job.dd_flag_doneShare"),
	}),
	"drill: a distinct count's values, without the empty one, paged": q("view", ["view.dd_rows"], {
		...by("view.viewer"),
		filters: isSet("view.viewer"),
		...ranked,
		limit: 2,
	}),
	"drill: a distinct count with its own where": q("comment", ["comment.dd_rows"], {
		...by("comment.thread"),
		filters: { all: [step("comment.state", "open"), isSet("comment.thread")] },
		...ranked,
	}),
	"drill: a sum's rows with a value, summed exactly, with its least": q(
		"job",
		["job.spend", "job.dd_rows", "job.dd_min_spend"],
		{ filters: isTrue("job.dd_set_spend") },
	),
	"drill: each item's value as stored": q("job", ["job.spend"], by("job.dd_value_spend")),
	"drill: rows that tie on their order (versions at one instant)": q(
		"version",
		["version.dd_rows"],
		{ filters: step("version.source", "mcp") },
	),
	"drill: rows that tie on their order (views at one instant)": q("view", ["view.dd_rows"], {
		filters: { member: "view.createdAt", op: "set", values: [] },
	}),
};
