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

	it("refuses a calc that reads a function, a change without a comparison, and bad cuts", () => {
		const week = { last: 7, unit: "day" as const, includeCurrent: true };
		const closure = queryClosure(deriveModel, {
			kind: "aggregate",
			source: "job",
			measures: [{ as: "m1", measure: "job.count" }],
			dimensions: [
				{ as: "d1", member: "job.status", other: true },
				{ as: "d2", member: "job.kind", limit: 2, other: true },
				{ as: "d3", member: "job.createdAt", limit: 2 },
			],
			time: { dimension: "job.createdAt", grain: "day", range: week },
			calc: [
				{ as: "c1", formula: { ref: "m1" }, fn: "share" },
				{ as: "c2", formula: { ref: "c1" } },
				{ as: "c3", formula: { ref: "m1" }, fn: "change" },
			],
		});
		expect(closure.issues.map((i) => i.path)).toEqual([
			["calc", 1],
			["calc", 2, "fn"],
			["calc", 2, "fn"],
			["dimensions", 0, "other"],
			["dimensions", 2, "limit"],
			["dimensions"],
		]);
	});
});
