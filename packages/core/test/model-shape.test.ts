import { describe, expect, it } from "vitest";
import { defineModel, type Model, ModelError, validateModel } from "../src/index";

/** A model from JSON or JavaScript, where the types do not reach: each wrong shape is named. */
function withSource(measures: object, dimensions: object = {}): Model {
	return {
		version: 1,
		sources: { task: { in: "main", key: ["id"], measures, dimensions } },
	} as unknown as Model;
}

const shaped = (model: Model) =>
	validateModel(model).map((i) => [i.code, i.path.join(".")] as const);

describe("a model with a wrong shape", () => {
	it("names an unknown measure kind, merge, a missing field and a bad percentile", () => {
		expect(
			shaped(
				withSource({
					a: { kind: "summ", merge: "sum" },
					b: { kind: "count", merge: "total" },
					c: { kind: "sum", of: "x", merge: "sum" },
					d: { kind: "percentile", of: "x", p: 42, merge: "none" },
				}),
			),
		).toEqual([
			["MODEL_SHAPE", "sources.task.measures.a.kind"],
			["MODEL_SHAPE", "sources.task.measures.b.merge"],
			["MODEL_SHAPE", "sources.task.measures.c.numeric"],
			["MODEL_SHAPE", "sources.task.measures.d.p"],
		]);
	});

	it("names an unknown dimension kind and an unknown time storage", () => {
		expect(
			shaped(
				withSource(
					{ n: { kind: "count", merge: "sum" } },
					{
						a: { kind: "text", column: "a" },
						c: { kind: "time", column: "c", storage: "timestamp" },
					},
				),
			),
		).toEqual([
			["MODEL_SHAPE", "sources.task.dimensions.a.kind"],
			["MODEL_SHAPE", "sources.task.dimensions.c.storage"],
		]);
	});

	it("is refused by defineModel with every problem, never a crash", () => {
		const model = withSource({ s: { kind: "avg", of: "x", merge: "none" } });
		expect(() => defineModel(model)).toThrow(ModelError);
		expect(() => defineModel(model)).toThrow(/sources\.task\.measures\.s\.numeric/u);
	});
});
