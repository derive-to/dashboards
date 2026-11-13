import { shareOf } from "../query/formulas";
import type { WireQuery } from "../query/types";

// The queries the conformance kit asks of a host, on the kit's dataset: every shape the
// library composes from grouped reads (totals, ranking, Other, comparisons, cuts, formulas,
// fill), every kind of measure, and members read through joins.

type Line = Omit<WireQuery["measures"][number], "id">;

const q = (
	source: string,
	measures: readonly (string | Line)[],
	more: Partial<WireQuery> = {},
): WireQuery => ({
	kind: "aggregate",
	source,
	measures: measures.map((m, i) => ({
		id: `m${i + 1}` as const,
		...(typeof m === "string" ? { measure: m } : m),
	})),
	...more,
});

const by = (...members: string[]) => ({
	dimensions: members.map((member, i) => ({ id: `d${i + 1}` as const, member })),
});

const RANGE = { from: "2026-11-01T00:00:00Z", to: "2026-11-05T00:00:00Z" } as const;
const days = (dimension: string, more: Partial<NonNullable<WireQuery["time"]>> = {}) => ({
	time: { dimension, grain: "day" as const, range: RANGE, ...more },
});

/** The kit's queries by name. */
export const QUERIES: Readonly<Record<string, WireQuery>> = {
	jobs: q("job", ["job.count"]),
	"jobs by status": q("job", ["job.count", "job.spend"], { ...by("job.status"), total: true }),
	"top kind by spend, with Other": q("job", ["job.spend", "job.count"], {
		...by("job.kind"),
		limit: 1,
		other: true,
		total: true,
	}),
	"median duration by agent name (case-insensitive, through a join)": q(
		"job",
		["job.durationP50", "job.count"],
		by("job.agent.name"),
	),
	"jobs filtered on a joined member": q("job", ["job.count"], {
		...by("job.status"),
		filters: { member: "job.agent.name", op: "in", values: ["builder", "zz"] },
	}),
	"jobs not set, contains and not": q("job", ["job.count"], {
		...by("job.kind"),
		filters: {
			any: [
				{ member: "job.status", op: "contains", values: ["ail"] },
				{ not: { member: "job.agent.name", op: "notSet", values: [] } },
			],
		},
	}),
	"jobs per day, filled, against the previous period": q("job", ["job.count", "job.spend"], {
		...days("job.createdAt", { compare: "previous_period" }),
		fill: "zero",
		total: true,
	}),
	"share of jobs by status, ranked by a dimension": q("job", ["job.count"], {
		...by("job.status", "job.kind"),
		calc: [{ id: "c1", formula: shareOf("m1"), format: "percent" }],
		order: [{ by: "d2", dir: "desc" }],
		limit: 2,
		other: true,
	}),
	"a dimension's own top 1, with its Other": q("job", ["job.count"], {
		dimensions: [
			{ id: "d1", member: "job.kind", limit: 1, other: true },
			{ id: "d2", member: "job.status" },
		],
	}),
	"spend of done jobs per kind (a line's filter)": q(
		"job",
		[{ measure: "job.spend", filter: { member: "job.status", op: "equals", values: ["done"] } }],
		by("job.kind"),
	),
	"versions by their artifact's kind (tenant and policy through a parent)": q(
		"version",
		["version.count", "version.artifacts"],
		{ ...by("version.artifact.kind", "version.source"), total: true },
	),
	"open threads (a measure's own filter) by state": q(
		"comment",
		["comment.openThreads", "comment.count"],
		{ ...by("comment.state"), ...days("comment.createdAt") },
	),
	"viewers by kind": q("view", ["view.viewers", "view.count"], by("view.viewerKind")),
	"artifacts by kind (a source's where)": q("artifact", ["artifact.count"], by("artifact.kind")),
	"agents by name": q("agent", ["agent.count"], by("agent.name")),
};
