import { describe, expect, it } from "vitest";
import { type Control, controlFieldIssues } from "../src/index";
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
const issues = (control: Control) =>
	controlFieldIssues([control], deriveModel).map(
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
	});
});
