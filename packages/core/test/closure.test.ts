import { describe, expect, it } from "vitest";
import { queryClosure } from "../src/index";
import { deriveModel } from "./fixtures/derive-model";

describe("a query's closure", () => {
	it("names every source and member it reads, a joined member as its target's own", () => {
		const closure = queryClosure(deriveModel, {
			kind: "aggregate",
			source: "job",
			measures: [{ as: "m1", measure: "job.spend" }],
			dimensions: [{ as: "d1", member: "job.agent.name" }],
			filters: { member: "job.status", op: "equals", values: ["done"] },
			time: { dimension: "job.createdAt", range: { last: 7, unit: "day", includeCurrent: true } },
		});
		expect(closure).toEqual({
			sources: ["agent", "job"],
			members: ["agent.name", "job.createdAt", "job.spend", "job.status"],
			issues: [],
		});
	});

	it("reports every reference that does not resolve, with its path", () => {
		const closure = queryClosure(deriveModel, {
			kind: "aggregate",
			source: "job",
			measures: [{ as: "m1", measure: "job.nope" }],
			dimensions: [{ as: "d1", member: "job.status" }],
			order: [{ by: "m2", dir: "desc" }],
			time: { dimension: "job.status", range: { last: 7, unit: "day", includeCurrent: true } },
		});
		expect(closure.issues.map((i) => i.path)).toEqual([
			["measures", 0, "measure"],
			["time", "dimension"],
			["order", 0],
		]);
	});
});
