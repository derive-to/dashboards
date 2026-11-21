import { describe, expect, it } from "vitest";
import { type Control, controlFieldIssues, type Model } from "../src/index";
import { deriveModel } from "./fixtures/derive-model";

// A filter control names a field of the model, and may name the same field on other sources
// (`also`), so one control reaches the tiles of each. A name that could never apply is a
// mistake to fix where the dashboard is written, not a filter that silently narrows nothing.

const status = (more: Partial<Extract<Control, { kind: "filter" }>> = {}): Control => ({
	id: "status",
	label: "Status",
	kind: "filter",
	member: "job.status",
	ops: ["equals", "in"],
	multi: true,
	...more,
});
// The fixture's job, with a field of each declared kind that holds text or another type: the
// agent's name read through a join, a bucket's labels, and expressions of text and of numbers.
const { job } = deriveModel.sources;
const model: Model = {
	...deriveModel,
	sources: {
		...deriveModel.sources,
		job: {
			...job,
			dimensions: {
				...job.dimensions,
				agentName: { kind: "ref", join: "agent", label: "name" },
				costBand: { kind: "bucket", of: "cost_micro_usd", edges: [1], labels: ["low", "high"] },
				loud: { kind: "expr", expr: { fn: "lower_fold", args: [{ col: "kind" }] }, type: "string" },
				tries: { kind: "expr", expr: { col: "tries" }, type: "number" },
				secret: { kind: "string", column: "secret", collation: "binary", sensitive: true },
			},
		},
	},
};
const issues = (control: Control, offer?: (id: string) => boolean) =>
	controlFieldIssues([control], model, offer).map(
		({ path, message }) => `${path.join(".")}: ${message}`,
	);

describe("a filter control's fields", () => {
	it("are fine when each is a field of the model, on a source of its own, of one kind", () => {
		expect(issues(status())).toEqual([]);
		expect(issues(status({ also: ["artifact.kind"] }))).toEqual([]);
	});

	it("name a field the model has", () => {
		expect(issues(status({ member: "job.nope" }))).toEqual([
			'0.member: "job.nope" is not a field of the model.',
		]);
		expect(issues(status({ also: ["artifact.nope"] }))).toEqual([
			'0.also.0: "artifact.nope" is not a field of the model.',
		]);
	});

	it("name one field a source: a tile takes the first its source reads, so a second never applies", () => {
		expect(issues(status({ also: ["job.kind"] }))[0]).toBe(
			'0.also.0: "job.kind" is on "job", which "job.status" already covers: a tile on "job" would never use it.',
		);
	});

	it("name fields of one kind: a pick of texts cannot narrow a field of numbers", () => {
		expect(issues(status({ also: ["artifact.createdAt"] }))[0]).toBe(
			'0.also.0: "artifact.createdAt" is a time, and "job.status" is a string: one pick cannot narrow both.',
		);
		expect(issues(status({ member: "agent.name", also: ["job.tries"] }))[0]).toBe(
			'0.also.0: "job.tries" is a number, and "agent.name" is a string: one pick cannot narrow both.',
		);
	});

	it("compare the type of value each field holds, not how the model declares it", () => {
		// The same text read through a join, a bucket's labels and a text expression all hold
		// strings, so one pick narrows each, as composing a tile does.
		for (const also of ["job.agentName", "job.costBand", "job.loud"])
			expect(issues(status({ member: "agent.name", also: [also] }))).toEqual([]);
	});

	it("offer the field a typo meant, only among those the asker may read", () => {
		const typo = status({ also: ["artifact.kinf"] });
		expect(issues(typo)).toEqual(['0.also.0: "artifact.kinf" is not a field of the model.']);
		expect(issues(typo, () => true)).toEqual([
			'0.also.0: "artifact.kinf" is not a field of the model. Did you mean "artifact.kind"?',
		]);
		expect(issues(typo, (id) => id !== "artifact.kind")).toEqual([
			'0.also.0: "artifact.kinf" is not a field of the model.',
		]);
		expect(issues(status({ member: "job.secrt" }), () => true)).toEqual([
			'0.member: "job.secrt" is not a field of the model.',
		]);
	});
});
