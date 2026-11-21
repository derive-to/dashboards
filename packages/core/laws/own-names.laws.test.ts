import { describe, expect, it } from "vitest";
import {
	type Control,
	composeTile,
	controlFieldIssues,
	type Doc,
	resolveDimension,
} from "../src/index";
import { resolveMeasure } from "../src/model/member";
import { queryClosure } from "../src/query/closure";
import { deriveModel } from "../test/fixtures/derive-model";

/**
 * A name from outside the model (a query, a filter control, an edit) names only what the model
 * itself declares: never what every object inherits. Each such name, as a source, a field or a
 * join, resolves to nothing and throws nothing, in the resolver and in everything that reads a
 * field through it, so the model check, composing a tile and the queries agree.
 */

const INHERITED = ["toString", "__proto__", "constructor", "hasOwnProperty", "valueOf"] as const;

/** Every member id with one inherited name in it: as source, as field, as join. */
const ids = INHERITED.flatMap((name) => [
	{ source: name, id: `${name}.status` },
	{ source: "job", id: `job.${name}` },
	{ source: "job", id: `job.${name}.name` },
	{ source: "job", id: `job.agent.${name}` },
]);

const control = (member: string): Control => ({
	id: "f",
	label: "F",
	kind: "filter",
	member,
	ops: ["equals"],
	multi: false,
});

const doc = (member: string): Doc => ({
	specVersion: 1,
	meta: { title: "Jobs" },
	tabs: [{ id: "main", title: "Main", layout: [] }],
	widgets: {
		n: {
			kind: "number",
			title: "N",
			queries: {
				main: { kind: "aggregate", source: "job", measures: [{ id: "n", measure: "job.count" }] },
			},
		},
	},
	controls: [control(member)],
	scope: { bySource: {} },
});

describe("an inherited name", () => {
	it.each(ids)("does not resolve as a dimension or a measure: $id", ({ source, id }) => {
		expect(resolveDimension(deriveModel, source, id)).toBeUndefined();
		expect(resolveMeasure(deriveModel, source, id)).toBeUndefined();
	});

	it.each(ids)("is not a field a filter control may name: $id", ({ id }) => {
		expect(controlFieldIssues([control(id)], deriveModel).map((i) => i.code)).toEqual([
			"CONTROL_FIELD",
		]);
		const also = { ...control("job.status"), also: [id] };
		expect(controlFieldIssues([also], deriveModel).map((i) => i.code)).toEqual(["CONTROL_FIELD"]);
	});

	it.each(ids)("narrows no tile: a pick through it is dropped, $id", ({ id }) => {
		const tile = composeTile({
			model: deriveModel,
			doc: doc(id),
			widgetId: "n",
			picks: { f: { op: "equals", values: ["x"] } },
		});
		expect(tile.query.filters).toBeUndefined();
		expect(tile.coverage).toEqual({ applied: [], dropped: ["f"] });
	});
});

describe("a query that names what every object inherits", () => {
	it.each(INHERITED)("has no source %s: the check says so and nothing is read", (name) => {
		const found = queryClosure(deriveModel, {
			kind: "aggregate",
			source: name,
			measures: [{ id: "m1", measure: `${name}.count` }],
		});
		expect(found.sources).toEqual([]);
		expect(found.issues.map((issue) => issue.message)).toEqual([`There is no source "${name}".`]);
	});

	it.each(INHERITED)("has no one-to-many join %s to count through", (name) => {
		const found = queryClosure(deriveModel, {
			kind: "aggregate",
			source: "job",
			measures: [{ id: "m1", measure: "job.count" }],
			filters: { some: { join: name, where: { member: "job.status", op: "set", values: [] } } },
		});
		expect(found.issues.map((issue) => issue.message)).toEqual([
			`"${name}" is not a one-to-many join of "job".`,
		]);
	});
});
