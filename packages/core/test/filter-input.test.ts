import { describe, expect, it } from "vitest";
import { emptyDoc } from "../src/index";
import { parseDocument, parseWireQuery } from "../src/schema";

const query = (filters: unknown) => ({
	kind: "aggregate",
	source: "events",
	measures: [{ id: "m1", measure: "events.count" }],
	filters,
});

const scoped = (filter: unknown) => {
	const doc = emptyDoc("Traffic");
	return { ...doc, scope: { ...doc.scope, bySource: { events: filter } } };
};

/** What a parse accepted, or undefined when it refused. */
const filtersOf = (parsed: ReturnType<typeof parseWireQuery>) =>
	"query" in parsed ? parsed.query.filters : undefined;
const scopeOf = (parsed: ReturnType<typeof parseDocument>) =>
	"doc" in parsed ? parsed.doc.scope.bySource["events"] : undefined;

/** Every problem's message, or "" when the input was accepted. */
const problems = (parsed: { ok: true } | { ok: false; issues: readonly { message: string }[] }) =>
	"issues" in parsed ? parsed.issues.map((issue) => issue.message).join(" | ") : "";

describe("a filter test as a person writes it", () => {
	it('takes "is set" and "is not set" without values, in a query and a document', () => {
		for (const op of ["set", "notSet"]) {
			const parsed = parseWireQuery(query({ member: "events.country", op }));
			expect(filtersOf(parsed)).toEqual({
				member: "events.country",
				op,
				values: [],
			});
			const doc = parseDocument(scoped({ id: "has", member: "events.country", op }));
			expect(scopeOf(doc)).toEqual({
				id: "has",
				member: "events.country",
				op,
				values: [],
			});
		}
	});

	it("still needs values for a test that compares", () => {
		const parsed = parseWireQuery(query({ all: [{ member: "events.country", op: "equals" }] }));
		expect(problems(parsed)).toMatch(/all\.0.*values/u);
	});

	it("names the problem deep inside a stored filter, not just that the input is invalid", () => {
		const parsed = parseDocument(
			scoped({ id: "f", all: [{ id: "a", member: "events.country", op: "equals", values: "US" }] }),
		);
		const text = problems(parsed);
		expect(text).toContain("all.0");
		expect(text).toContain("values");
		expect(text).not.toBe("Invalid input");
	});

	it("says what a filter node can be when it is none of them", () => {
		const parsed = parseDocument(scoped({ id: "f", where: [] }));
		expect(problems(parsed)).toContain("Expected an object with `all`");
	});
});
