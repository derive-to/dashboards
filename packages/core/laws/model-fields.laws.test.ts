import { describe, expect, it } from "vitest";
import { deriveModel } from "../src/conformance/dataset-model";
import { type Model, validateModel } from "../src/index";
import { model as drillModel } from "../test/drill-model";
import { everyShape } from "../test/fixtures/every-shape-model";
import { ciModel } from "./engine-ci-model";

/**
 * No object of a model takes a field the library does not know. A model is plain data and its
 * literal keeps its own type, so the type checker lets a misspelling through; read as absent, a
 * misspelt `where` counts every row and a misspelt `policy` shows every row. The law: put a
 * field of an unknown name into any object of a valid model, and the model is refused with that
 * one field named at its place.
 *
 * The same holds for the shape itself: an object given as a list of itself has none of its
 * fields, so it is refused too, where it would have read as every field left out.
 *
 * The objects are found here by walking the model as data, not by asking the check which it
 * reads, so an object the check forgot fails the law. Only maps by name are left out: they hold
 * the author's own names (a source, a measure, a tone's value), which other checks read.
 */
type Path = readonly (string | number)[];

const MAPS: ReadonlySet<unknown> = new Set([
	"sources",
	"policies",
	"measures",
	"dimensions",
	"joins",
	"segments",
	"tones",
]);

/** Whether the object at a path is a map by name: one of `MAPS`, or a tenant's columns by key. */
function isMap(path: Path): boolean {
	const last = path.at(-1);
	return MAPS.has(last) || (last === "columns" && path.at(-2) === "tenant");
}

/** The path of every object of a value, the value's own first. */
function objects(value: unknown, path: Path = []): Path[] {
	if (Array.isArray(value)) return value.flatMap((v: unknown, i) => objects(v, [...path, i]));
	if (typeof value !== "object" || value === null) return [];
	const inner = Object.entries(value).flatMap(([key, v]) => objects(v, [...path, key]));
	return [path, ...inner];
}

/** The model with a field of a given name put into the object at a path. */
function withField(model: Model, path: Path, name = "zz"): Model {
	const copy: unknown = structuredClone(model);
	let at = copy;
	for (const step of path) at = Reflect.get(at as object, step);
	Object.defineProperty(at, name, {
		value: 1,
		enumerable: true,
		writable: true,
		configurable: true,
	});
	return copy as Model;
}

/** The model with the object at a path wrapped in a list: the same fields, one level too deep. */
function listed(model: Model, path: Path): unknown {
	const copy: unknown = structuredClone(model);
	const last = path.at(-1);
	if (last === undefined) return [copy];
	let at = copy;
	for (const step of path.slice(0, -1)) at = Reflect.get(at as object, step);
	Reflect.set(at as object, last, [Reflect.get(at as object, last)]);
	return copy;
}

const MODELS: readonly (readonly [string, Model, number])[] = [
	["a model with every kind of object", everyShape, 70],
	["the conformance model", deriveModel, 60],
	["the drill model", drillModel, 20],
	["the case-insensitive model", ciModel, 5],
];

describe.each(MODELS)("in %s", (_name, model, atLeast) => {
	const sites = objects(model).filter((path) => !isMap(path));

	it("the model itself holds no unknown field", () => {
		expect(validateModel(model)).toEqual([]);
		expect(sites.length).toBeGreaterThanOrEqual(atLeast);
	});

	it("a field of an unknown name in any object is refused, named at its place", () => {
		for (const path of sites) {
			const issues = validateModel(withField(model, path));
			expect(issues.map((i) => [i.code, i.path.join(".")])).toEqual([
				["MODEL_FIELD_UNKNOWN", [...path, "zz"].join(".")],
			]);
		}
	});

	it("a field named as every object's own constructor is refused the same way", () => {
		for (const path of sites) {
			const issues = validateModel(withField(model, path, "constructor"));
			expect(issues.map((i) => [i.code, i.path.join("."), i.message.slice(0, 31)])).toEqual([
				[
					"MODEL_FIELD_UNKNOWN",
					[...path, "constructor"].join("."),
					'"constructor" is not a field of',
				],
			]);
		}
	});

	it("an object given as a list of itself is refused at its place: its fields are never read as absent", () => {
		for (const path of sites) {
			// SAFETY: the law gives the check a model of a shape the types refuse.
			const issues = validateModel(listed(model, path) as Model);
			expect(issues.map((i) => [i.code, i.path.join(".")])).toContainEqual([
				"MODEL_SHAPE",
				path.join("."),
			]);
		}
	});
});
