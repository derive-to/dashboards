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

const unitKinds = ["sum", "min", "max", "avg", "percentile"];
const badUnits = Object.fromEntries(
	unitKinds.map((kind) => [
		kind,
		{
			kind,
			of: "x",
			merge: kind === "sum" ? "sum" : "none",
			unit: { currency: "USD" },
			...(kind === "percentile" ? { p: 50 } : { numeric: "float" }),
		},
	]),
);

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

	it("names a missing kind, merge or storage as missing, never as the text undefined", () => {
		const messages = validateModel(
			withSource(
				{ a: { merge: "sum" }, b: { kind: "sum", of: "x", numeric: "float" } },
				{ c: { column: "c" }, d: { kind: "time", column: "d" } },
			),
		).map((i) => i.message);
		expect(messages).toEqual([
			'"kind" is missing: one of "count", "sum", "min", "max", "avg", "percentile", "ratio".',
			'"merge" is missing: one of "sum", "min", "max", "none".',
			'"kind" is missing: one of "string", "number", "boolean", "time", "ref", "bucket", "expr".',
			'A time needs "storage".',
		]);
	});

	it("names a structured unit on every measure that accepts a unit", () => {
		expect(shaped(withSource(badUnits))).toEqual(
			unitKinds.map((kind) => ["MODEL_SHAPE", `sources.task.measures.${kind}.unit`]),
		);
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

	it("names a records list that is not a list and a noun that is not two words, never a crash", () => {
		const hinted = (more: object) =>
			({
				version: 1,
				sources: { task: { in: "main", key: ["id"], measures: {}, dimensions: {}, ...more } },
			}) as unknown as Model;
		expect(shaped(hinted({ records: { columns: "status" } }))).toEqual([
			["MODEL_SHAPE", "sources.task.records.columns"],
		]);
		expect(shaped(hinted({ records: { order: { at: "desc" } } }))).toEqual([
			["MODEL_SHAPE", "sources.task.records.order"],
		]);
		expect(shaped(hinted({ noun: "task" }))).toEqual([["MODEL_SHAPE", "sources.task.noun"]]);
		expect(shaped(hinted({ description: ["Work to do."] }))).toEqual([
			["MODEL_SHAPE", "sources.task.description"],
		]);
		expect(shaped(hinted({ description: "Work to do." }))).toEqual([]);
		expect(shaped(hinted({ records: { order: [["status", "sideways"]] } }))).toEqual([
			["MODEL_SHAPE", "sources.task.records.order.0"],
		]);
		expect(shaped(hinted({ records: { order: ["status"] } }))).toEqual([
			["MODEL_SHAPE", "sources.task.records.order.0"],
		]);
	});
});
