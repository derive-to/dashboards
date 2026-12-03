import { describe, expect, it } from "vitest";
import { queryClosure } from "../src/index";
import { deriveModel } from "./fixtures/derive-model";

describe("a query's closure", () => {
	it("names every source and member it reads, a joined member as its target's own", () => {
		const closure = queryClosure(deriveModel, {
			kind: "aggregate",
			source: "job",
			measures: [{ id: "m1", measure: "job.spend" }],
			dimensions: [{ id: "d1", member: "job.agent.name" }],
			filters: { member: "job.status", op: "equals", values: ["done"] },
			time: { dimension: "job.createdAt", range: { last: 7, unit: "day", includeCurrent: true } },
		});
		expect(closure).toEqual({
			sources: ["agent", "job"],
			members: ["agent.name", "job.createdAt", "job.spend", "job.status"],
			joined: { sources: [], members: [] },
			issues: [],
		});
	});

	it("says apart what a ref reads on the source it joins: that source, and each field declared on its label column", () => {
		const job = deriveModel.sources.job;
		const agent = deriveModel.sources.agent;
		const model = {
			...deriveModel,
			sources: {
				...deriveModel.sources,
				job: {
					...job,
					dimensions: {
						...job.dimensions,
						agentName: { kind: "ref" as const, join: "agent", label: "name" },
					},
				},
				agent: {
					...agent,
					dimensions: {
						...agent.dimensions,
						// A second field on the label's column.
						alias: { kind: "string" as const, column: "name", collation: "ci" as const },
					},
				},
			},
		};
		const closure = queryClosure(model, {
			kind: "aggregate",
			source: "job",
			measures: [{ id: "m1", measure: "job.count" }],
			dimensions: [{ id: "d1", member: "job.agentName" }],
		});
		// The ref is a field of its own source, and a grant on it is asked by its own id.
		expect(closure.sources).toEqual(["job"]);
		expect(closure.members).toEqual(["job.agentName", "job.count"]);
		expect(closure.joined).toEqual({ sources: ["agent"], members: ["agent.alias", "agent.name"] });
	});

	it("reports every reference that does not resolve, with its path", () => {
		const closure = queryClosure(deriveModel, {
			kind: "aggregate",
			source: "job",
			measures: [{ id: "m1", measure: "job.nope" }],
			dimensions: [{ id: "d1", member: "job.status" }],
			order: [{ by: "m2", dir: "desc" }],
			time: { dimension: "job.status", range: { last: 7, unit: "day", includeCurrent: true } },
		});
		expect(closure.issues.map((i) => i.path)).toEqual([
			["measures", 0, "measure"],
			["time", "dimension"],
			["order", 0],
		]);
	});

	it("offers the member a mistyped id most likely meant, only among those offered, never hidden or sensitive", () => {
		const query = (measure: string, member: string, offer: (id: string) => boolean = () => true) =>
			queryClosure(
				deriveModel,
				{
					kind: "aggregate",
					source: "job",
					measures: [{ id: "m1", measure }],
					dimensions: [{ id: "d1", member }],
				},
				offer,
			).issues.map((i) => i.message);
		// No offer, or an offer that leaves the meant member out: no member is named.
		expect(query("job.spned", "job.status", () => false)).toEqual([
			'"job.spned" is not a measure of "job".',
		]);
		expect(query("job.spned", "job.status", (id) => id !== "job.spend")).toEqual([
			'"job.spned" is not a measure of "job".',
		]);
		expect(query("job.spned", "job.stauts")).toEqual([
			'"job.spned" is not a measure of "job". Did you mean "job.spend"?',
			'"job.stauts" is not a dimension of "job". Did you mean "job.status"?',
		]);
		expect(query("job.zzzzz", "job.status")).toEqual(['"job.zzzzz" is not a measure of "job".']);
		const job = deriveModel.sources.job;
		const hidden = {
			...deriveModel,
			sources: {
				...deriveModel.sources,
				job: {
					...job,
					measures: { ...job.measures, spend: { ...job.measures.spend, hidden: true } },
				},
			},
		};
		const issues = queryClosure(
			hidden,
			{ kind: "aggregate", source: "job", measures: [{ id: "m1", measure: "job.spned" }] },
			() => true,
		).issues;
		expect(issues.map((i) => i.message)).toEqual(['"job.spned" is not a measure of "job".']);
	});

	it("refuses a total of a calc that reads around, a previous value without a comparison, and bad cuts", () => {
		const week = { last: 7, unit: "day" as const, includeCurrent: true };
		const closure = queryClosure(deriveModel, {
			kind: "aggregate",
			source: "job",
			measures: [{ id: "m1", measure: "job.count" }],
			dimensions: [
				{ id: "d1", member: "job.status", other: true, rankBy: { by: "m1", dir: "asc" } },
				{ id: "d2", member: "job.kind", limit: 2, other: true, rankBy: { by: "m9", dir: "asc" } },
				{ id: "d3", member: "job.createdAt", limit: 2 },
			],
			time: { dimension: "job.createdAt", grain: "day", range: week },
			calc: [
				{ id: "c1", formula: { op: "/", args: [{ ref: "m1" }, { ref: "m1", of: "total" }] } },
				{ id: "c2", formula: { ref: "c1", of: "total" } },
				{ id: "c3", formula: { ref: "m1", of: "previous" } },
			],
		});
		expect(closure.issues.map((i) => i.path)).toEqual([
			["dimensions", 1, "rankBy"],
			["calc", 1, "formula"],
			["calc", 2, "formula"],
			["calc", 2, "formula"],
			["dimensions", 0, "other"],
			["dimensions", 0, "rankBy"],
			["dimensions", 2, "limit"],
			["dimensions"],
		]);
	});
});
