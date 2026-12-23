import { describe, expect, it } from "vitest";
import { defineModel, type Model, ModelError, validateModel } from "../src/index";
import { everyShape } from "./fixtures/every-shape-model";

/** The model with one value set at a path: a field the types would refuse, as JSON or JavaScript gives it. */
function withAt(path: readonly (string | number)[], value: unknown): Model {
	const model: unknown = structuredClone(everyShape);
	let at = model;
	for (const step of path.slice(0, -1)) at = Reflect.get(at as object, step);
	Reflect.set(at as object, path.at(-1) ?? "", value);
	return model as Model;
}

const found = (model: Model) =>
	validateModel(model).map((i) => [i.code, i.path.join(".")] as const);

const project = ["sources", "project"] as const;

/**
 * A field of another kind of object, put where it is not one: where it sits. A name that is a
 * field of nothing is `model-fields.laws`' (an unknown name at every object of four models).
 */
const MISSPELT: readonly (readonly [string, readonly (string | number)[]])[] = [
	["the model's tenant", ["tenant", "key"]],
	["a source's tenant", [...project, "tenant", "column"]],
	["a filter's all", [...project, "where", "any"]],
	["a count measure", [...project, "measures", "count", "of"]],
	["a ratio measure", [...project, "measures", "rate", "of"]],
	["a time dimension", [...project, "dimensions", "createdAt", "zone"]],
	["a datePart expression", [...project, "dimensions", "month", "expr", "zone"]],
	["a ref dimension", ["sources", "task", "dimensions", "projectName", "column"]],
];

describe("a field the library does not know", () => {
	it("is absent from the model the tests are made from", () => {
		expect(validateModel(everyShape)).toEqual([]);
	});

	it.each(MISSPELT)("is named in %s, at its place, and nothing else is", (_what, path) => {
		expect(found(withAt(path, "x"))).toEqual([["MODEL_FIELD_UNKNOWN", path.join(".")]]);
	});

	it("says what was likely meant and what the object does hold", () => {
		const [wher] = validateModel(withAt([...project, "measures", "count", "wher"], {}));
		expect(wher?.message).toBe(
			'"wher" is not a field of a count measure. Did you mean "where"? Its fields are kind, merge, distinct, where, label, description, aliases, sensitive, hidden, params, better, drill, places, quantity.',
		);
		const [far] = validateModel(withAt([...project, "noun", "plural"], "projects"));
		expect(far?.message).toBe(
			'"plural" is not a field of a source\'s noun. Its fields are one, other.',
		);
	});

	it("says where a field an earlier release had went", () => {
		const [link] = validateModel(withAt([...project, "records", "link"], "/projects/{id}"));
		expect(link?.code).toBe("MODEL_FIELD_UNKNOWN");
		expect(link?.message).toMatch(/^records\.link was removed: pass itemLinks/u);
	});

	it("refuses the engine's own mark on a query's filter", () => {
		expect(found(withAt([...project, "where", "all", 0, "broad"], true))).toEqual([
			["MODEL_FIELD_UNKNOWN", "sources.project.where.all.0.broad"],
		]);
	});

	it("is refused by defineModel: a misspelt policy never reads as no policy", () => {
		const { policy, ...rest } = everyShape.sources.project;
		const model = withAt(project, { ...rest, polcy: policy });
		expect(() => defineModel(model)).toThrow(ModelError);
		expect(() => defineModel(model)).toThrow(/sources\.project\.polcy.*Did you mean "policy"/u);
	});
});

describe("an object that holds none of the fields it must hold one of", () => {
	it.each([
		["a source's tenant", [...project, "tenant"], { colums: { org: "org_id" } }, "columns"],
		["a source's policy", [...project, "policy"], { rule: [] }, "rules"],
		["an expression", [...project, "measures", "spend", "of"], { colum: "a" }, "col"],
	] as const)("is named for %s, never a crash", (_what, path, value, meant) => {
		const issues = validateModel(withAt(path, value));
		expect(issues.map((i) => [i.code, i.path.join(".")])).toEqual([
			["MODEL_SHAPE", path.join(".")],
		]);
		expect(issues[0]?.message).toContain(`Did you mean "${meant}"?`);
	});
});

describe("a value that is not the object, map or list it must be", () => {
	it.each([
		["a rule's roles given as a word", ["policies", "team", "rules", 0, "when", "roles"], "admin"],
		["a policy's rules given as a word", ["policies", "team", "rules"], "all"],
		["a source's where given as SQL text", [...project, "where"], "name is not null"],
		["a source's key given as a word", [...project, "key"], "id"],
		["a source's measures given as a list", [...project, "measures"], []],
		["the model's tenant keys given as a word", ["tenant", "keys"], "org"],
	] as const)("is named: %s", (_what, path, value) => {
		const issues = validateModel(withAt(path, value));
		expect(issues.map((i) => [i.code, i.path.join(".")])).toContainEqual([
			"MODEL_SHAPE",
			path.join("."),
		]);
	});

	it.each([
		[
			"a rule's channel that is neither a word nor a list of words",
			["policies", "team", "rules", 0, "when", "channel"],
			{ 0: "server" },
		],
		[
			"a rule's allow that is another word than all or none",
			["policies", "team", "rules", 0, "allow"],
			"All",
		],
		[
			"a policy's via that is neither a word nor a list of words",
			["sources", "task", "policy", "via"],
			{ project: 1 },
		],
	] as const)("is named, where it used to crash the check: %s", (_what, path, value) => {
		expect(found(withAt(path, value))).toEqual([["MODEL_SHAPE", path.join(".")]]);
	});

	it("says what the value should have been", () => {
		const [issue] = validateModel(withAt(["policies", "team", "rules", 0, "when"], []));
		expect(issue?.message).toBe("A rule's when is an object, not a list.");
	});

	it("names an empty filter, and a filter with no member, where it used to crash", () => {
		for (const where of [{}, { op: "set", values: [] }, { not: {} }, { all: [{}] }]) {
			const issues = validateModel(withAt([...project, "where"], where));
			expect(issues.length).toBeGreaterThan(0);
			expect(issues.every((i) => i.code === "MODEL_SHAPE")).toBe(true);
		}
	});

	it("refuses shared: false, which the engine would read as shared", () => {
		expect(found(withAt(["sources", "currency", "tenant"], { shared: false }))).toEqual([
			["MODEL_SHAPE", "sources.currency.tenant.shared"],
		]);
	});
});

describe("an unknown field beside another problem", () => {
	it("is named with it, in one pass: a misspelling does not hide a policy that does not exist", () => {
		const { policy: _policy, ...rest } = everyShape.sources.project;
		const model = withAt(project, { ...rest, policy: "owners", descripton: "Projects" });
		expect(found(model)).toEqual([
			["MODEL_FIELD_UNKNOWN", "sources.project.descripton"],
			["POLICY_UNKNOWN", "sources.project.policy"],
		]);
	});
});

describe("a name every JavaScript object has", () => {
	it("is refused as a field like any other, with the usual message", () => {
		for (const name of ["constructor", "toString", "__proto__"]) {
			const model: unknown = JSON.parse(
				JSON.stringify(everyShape).replace('"one":"project"', `"${name}":1,"one":"project"`),
			);
			const issues = validateModel(model as Model);
			expect(issues.map((i) => [i.code, i.path.join(".")])).toEqual([
				["MODEL_FIELD_UNKNOWN", `sources.project.noun.${name}`],
			]);
			expect(issues[0]?.message).toBe(
				`"${name}" is not a field of a source's noun. Its fields are one, other.`,
			);
		}
	});

	it("is not a kind: a measure or dimension of kind constructor is named, never a crash", () => {
		expect(found(withAt([...project, "measures", "count", "kind"], "constructor"))).toEqual([
			["MODEL_SHAPE", "sources.project.measures.count.kind"],
		]);
		expect(found(withAt([...project, "dimensions", "done", "kind"], "toString"))).toEqual([
			["MODEL_SHAPE", "sources.project.dimensions.done.kind"],
		]);
	});
});
