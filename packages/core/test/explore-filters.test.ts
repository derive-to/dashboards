import { describe, expect, it } from "vitest";
import type { Doc, Picks, StoredQuery } from "../src/index";
import { exploreFrom } from "../src/query/explore";
import { stripIds } from "../src/query/filter";

// A tile explored carries a filter for each source (a host's own bar's pick) into its query, as
// it carries a field's pick; a widget that keeps its own filters carries none of them.

const jobs: StoredQuery = {
	kind: "aggregate",
	source: "job",
	measures: [{ id: "n", measure: "job.count" }],
};
const doc: Doc = {
	specVersion: 1,
	meta: { title: "Jobs" },
	tabs: [{ id: "main", title: "Main", layout: [] }],
	widgets: {
		jobs: { kind: "number", title: "Jobs", queries: { main: jobs } },
		own: { kind: "number", title: "Own", queries: { main: jobs }, display: { keepFilters: true } },
	},
	controls: [{ id: "where", label: "Filters", kind: "filters" }],
	scope: { bySource: {} },
};
const WHERE = {
	any: [
		{ member: "job.status", op: "equals", values: ["done"] },
		{ not: { member: "job.kind", op: "equals", values: ["run"] } },
	],
} as const;
const picks: Picks = {
	where: {
		bySource: { job: WHERE, artifact: { member: "artifact.kind", op: "equals", values: ["page"] } },
	},
};
const reads = () => true;

/** The carried filter of a tile explored, without its ids. */
const filterOf = (widgetId: string) => {
	const filters = exploreFrom(doc, widgetId, { picks }, reads).widget.queries.main?.filters;
	return filters === undefined ? filters : stripIds(filters);
};

describe("a tile explored with a filter for each source", () => {
	it("carries its source's filter whole, and none of another source's", () => {
		expect(filterOf("jobs")).toEqual({ all: [WHERE] });
		expect(exploreFrom(doc, "jobs", { picks }, reads).left).toEqual([]);
	});

	it("carries nothing into a widget that keeps its own filters", () => {
		expect(filterOf("own")).toBeUndefined();
	});
});
