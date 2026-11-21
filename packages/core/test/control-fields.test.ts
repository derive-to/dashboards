import { describe, expect, it } from "vitest";
import { type Control, controlFieldIssues, controlFieldOffers, type Model } from "../src/index";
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

	it("say a measure is a measure, to whoever may read it: it is in the model, and no typo", () => {
		const total = status({ also: ["artifact.count"] });
		expect(issues(total, () => true)).toEqual([
			'0.also.0: "artifact.count" is a measure, and a filter narrows by a dimension: a field of the rows themselves.',
		]);
		expect(issues(status({ member: "job.count" }), () => true)).toEqual([
			'0.member: "job.count" is a measure, and a filter narrows by a dimension: a field of the rows themselves.',
		]);
		// One the asker may not read is not described: the words are those for any unknown name.
		expect(issues(total)).toEqual(['0.also.0: "artifact.count" is not a field of the model.']);
	});

	it("read each field once, however many a control names: fifty sources cost fifty lookups, not their square", () => {
		const names = Array.from({ length: 50 }, (_x, at) => `s${String(at)}`);
		const plan = { kind: "string", column: "plan", collation: "binary" } as const;
		const sources = Object.fromEntries(
			names.map((name) => [name, { ...job, dimensions: { plan } }]),
		);
		const reads = { count: 0 };
		const counted = new Proxy(sources, {
			get(target, key, receiver) {
				reads.count += 1;
				return Reflect.get(target, key, receiver) as unknown;
			},
		});
		const [member = "", ...also] = names.map((name) => `${name}.plan`);
		const wide: Model = { ...deriveModel, sources: counted };
		expect(controlFieldIssues([status({ member, also })], wide)).toEqual([]);
		expect(reads.count).toBeLessThanOrEqual(names.length * 2);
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

	it("name the few members a refusal could offer, so a host is asked about those and not its whole model", () => {
		// A typo may have meant only the names near it; a measure is itself; a right field, nothing.
		const offers = (control: Control) => controlFieldOffers([control], model);
		expect(offers(status())).toEqual([]);
		expect(offers(status({ also: ["artifact.kinf"] }))).toEqual(["artifact.kind"]);
		expect(offers(status({ also: ["artifact.count"] }))).toEqual(["artifact.count"]);
		expect(offers(status({ member: "job.zzzzzzzz" }))).toEqual([]);
		// Never a field the model hides, as the refusal never offers one.
		expect(offers(status({ member: "job.secrt" }))).toEqual([]);
	});

	it("say the same with only those members offered as with every member offered", () => {
		for (const control of [
			status({ also: ["artifact.kinf"] }),
			status({ also: ["artifact.count"] }),
			status({ member: "job.statsu", also: ["artifact.kind", "artifact.kinf"] }),
		]) {
			const few = new Set(controlFieldOffers([control], model));
			expect(issues(control, (id) => few.has(id))).toEqual(issues(control, () => true));
		}
	});
});
