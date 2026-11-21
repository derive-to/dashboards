import { describe, expect, it } from "vitest";
import {
	defineModel,
	type Model,
	resultColumns,
	type StoredQuery,
	toWire,
	validateModel,
} from "../src/index";
import { column } from "../src/schema/answer-parts";
import { storedQuerySchema } from "../src/schema/document";
import { parseWireQuery } from "../src/schema/query";

// Which way is better for a measure or a calc is said, never guessed: the model's measure and
// the query's calc say it, and the answer's column carries it for a renderer to colour a change.

const model = defineModel({
	version: 1,
	sources: {
		task: {
			table: "task",
			in: "main",
			key: ["id"],
			measures: {
				done: { kind: "count", merge: "sum", better: "higher" },
				failed: { kind: "count", merge: "sum", better: "lower" },
				all: { kind: "count", merge: "sum" },
				hours: { kind: "sum", of: "hours", numeric: "float", merge: "sum", better: "lower" },
				failRate: { kind: "ratio", numerator: "failed", denominator: "all", merge: "none" },
				doneRate: {
					kind: "ratio",
					numerator: "failed",
					denominator: "all",
					merge: "none",
					better: "higher",
				},
			},
			dimensions: { createdAt: { kind: "time", column: "created_at", storage: "timestamptz" } },
		},
	},
});

/** The model with one measure or dimension replaced: a value the types would refuse, as JSON gives it. */
function withMember(kind: "measures" | "dimensions", name: string, def: object): Model {
	const copy: unknown = structuredClone(model);
	const task = Reflect.get(Reflect.get(copy as object, "sources") as object, "task") as object;
	Reflect.set(Reflect.get(task, kind) as object, name, def);
	return copy as Model;
}

const found = (m: Model) => validateModel(m).map((i) => [i.code, i.path.join(".")] as const);

describe("a measure's better", () => {
	it("is higher or lower on every kind of measure, a ratio's included", () => {
		expect(validateModel(model)).toEqual([]);
	});

	it.each([
		["a count", { kind: "count", merge: "sum" }],
		["a sum", { kind: "sum", of: "hours", numeric: "float", merge: "sum" }],
		["a ratio", { kind: "ratio", numerator: "failed", denominator: "all", merge: "none" }],
	])("is refused on %s when it is any other value, at its place", (_what, def) => {
		for (const better of ["up", "Higher", true, 1, null]) {
			const issues = validateModel(withMember("measures", "x", { ...def, better }));
			expect(issues.map((i) => [i.code, i.path.join(".")])).toEqual([
				["MODEL_SHAPE", "sources.task.measures.x.better"],
			]);
			expect(issues[0]?.message).toBe('A measure\'s better is "higher" or "lower".');
		}
	});

	it("is not a field of a dimension", () => {
		const dimension = { kind: "time", column: "c", storage: "timestamptz", better: "higher" };
		expect(found(withMember("dimensions", "createdAt", dimension))).toEqual([
			["MODEL_FIELD_UNKNOWN", "sources.task.dimensions.createdAt.better"],
		]);
	});
});

const base = { kind: "aggregate", source: "task", measures: [{ id: "m1", measure: "task.done" }] };

describe("a calc's better", () => {
	it("is taken on the wire, and any other value is refused at its place", () => {
		const calc = (better: unknown) => [{ id: "c1", formula: { ref: "m1" }, better }];
		expect(parseWireQuery({ ...base, calc: calc("lower") })).toMatchObject({ ok: true });
		expect(parseWireQuery({ ...base, calc: calc("down") })).toMatchObject({
			ok: false,
			issues: [{ path: ["calc", 0, "better"] }],
		});
	});

	it("is not taken on a query's measure entry: a measure's is the model's", () => {
		const measures = [{ id: "m1", measure: "task.done", better: "lower" }];
		expect(parseWireQuery({ ...base, measures }).ok).toBe(false);
	});

	it("is kept by a stored query and carried to the wire", () => {
		const stored: StoredQuery = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "a", measure: "task.done" }],
			calc: [{ id: "b", formula: { ref: "a" }, better: "lower" }],
		};
		expect(storedQuerySchema.safeParse(stored).success).toBe(true);
		expect(
			storedQuerySchema.safeParse({ ...stored, calc: [{ ...stored.calc?.[0], better: "x" }] })
				.success,
		).toBe(false);
		expect(toWire(stored).wire.calc).toEqual([
			{ id: "c1", formula: { ref: "m1" }, better: "lower" },
		]);
	});
});

describe("an answer's column", () => {
	const columns = resultColumns(model, {
		kind: "aggregate",
		source: "task",
		measures: [
			{ id: "m1", measure: "task.done" },
			{ id: "m2", measure: "task.failed" },
			{ id: "m3", measure: "task.all" },
			{ id: "m4", measure: "task.failRate" },
			{ id: "m5", measure: "task.doneRate" },
			{ id: "m6", measure: "task.hours" },
		],
		calc: [
			{ id: "c1", formula: { op: "-", args: [{ ref: "m2" }, { ref: "m2", of: "previous" }] } },
			{
				id: "c2",
				formula: { op: "-", args: [{ ref: "m2" }, { ref: "m2", of: "previous" }] },
				better: "lower",
			},
			{
				id: "c3",
				formula: { op: "-", args: [{ ref: "m2", of: "previous" }, { ref: "m2" }] },
				better: "higher",
			},
		],
	});
	const better = (id: string) => columns.find((c) => c.id === id)?.better;

	it("carries a measure's better from its definition, and none where the model says none", () => {
		expect([better("m1"), better("m2"), better("m3"), better("m6")]).toEqual([
			"higher",
			"lower",
			undefined,
			"lower",
		]);
		expect(columns.find((c) => c.id === "m3")).not.toHaveProperty("better");
	});

	it("carries a ratio's own better, never its numerator's", () => {
		expect([better("m4"), better("m5")]).toEqual([undefined, "higher"]);
	});

	it("carries a calc's own better only: a formula can turn the sign around", () => {
		expect([better("c1"), better("c2"), better("c3")]).toEqual([undefined, "lower", "higher"]);
		expect(columns.find((c) => c.id === "c1")).not.toHaveProperty("better");
	});

	it("is checked by the answer schema a client reads", () => {
		const done = columns.find((c) => c.id === "m1");
		expect(column.safeParse(done).success).toBe(true);
		expect(column.safeParse({ ...done, better: "up" }).success).toBe(false);
	});
});
