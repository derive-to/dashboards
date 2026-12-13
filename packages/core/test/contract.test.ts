import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CONTRACT_VERSION, emptyDoc } from "../src/index";
import { answerSchemas, tileLineSchema } from "../src/schema/index";

// Older readers accept extra keys at these loose object boundaries. Hash the shared shape
// so that genuinely optional capabilities can be used without pairing both upgrades.
const draft = answerSchemas["/dashboards/draft/start"].omit({ guardedDraftWrites: true });
const compatibleAnswers = {
	...answerSchemas,
	"/meta/schemas": answerSchemas["/meta/schemas"].omit({ rendererKinds: true }),
	"/dashboards/draft/start": draft,
	"/dashboards/new": draft,
	"/dashboards/draft/apply": answerSchemas["/dashboards/draft/apply"].extend({ draft }),
	"/dashboards/draft/undo": answerSchemas["/dashboards/draft/undo"].extend({ draft }),
	"/dashboards/draft/preview": answerSchemas["/dashboards/draft/preview"].omit({
		generation: true,
	}),
	"/dashboards/draft/rebase": draft,
};

/** The contract as data: each path's answer schema, and the tiles line, as JSON Schema. */
function fingerprint(): string {
	const queryDrill = answerSchemas["/query/run"].shape.drill.unwrap();
	const summary = answerSchemas["/dashboards/drill"].shape.summary.unwrap();
	const field = summary.shape.offered.element;
	const overlap = answerSchemas["/dashboards/draft/preview"].shape.overlaps.unwrap().element;
	const source = answerSchemas["/meta"].shape.sources.element;
	const member = source.shape.measures.element;
	// These additions are optional on the precise loose object that an older reader parses.
	const options: z.core.ToJSONSchemaParams = {
		unrepresentable: "any",
		override: ({ zodSchema, jsonSchema }) => {
			const fields = jsonSchema.properties;
			if (!fields) return;
			if (zodSchema === queryDrill) {
				delete fields.withoutItems;
				delete fields.series;
			}
			if (zodSchema === summary) delete fields.followingRange;
			if (zodSchema === field) delete fields.single;
			if (zodSchema === overlap) delete fields.dropWith;
			if (zodSchema === member) delete fields.quantity;
			if (zodSchema === source) {
				delete fields.description;
				delete fields.defaultTime;
			}
		},
	};
	const shapes = {
		...Object.fromEntries(
			Object.entries(compatibleAnswers).map(([path, schema]) => [
				path,
				z.toJSONSchema(schema, options),
			]),
		),
		"/dashboards/tiles": z.toJSONSchema(tileLineSchema, options),
	};
	return createHash("sha256").update(JSON.stringify(shapes)).digest("hex").slice(0, 16);
}

describe("the contract fingerprint", () => {
	it("accepts old and new answers for additive authoring capabilities", () => {
		const schemas = answerSchemas["/meta/schemas"];
		const old = { command: {}, query: {}, picks: {}, display: {}, bodies: {} };
		expect(schemas.safeParse(old).success).toBe(true);
		expect(schemas.safeParse({ ...old, rendererKinds: ["bar"] }).success).toBe(true);
		expect(schemas.safeParse({ ...old, rendererKinds: [5] }).success).toBe(false);
		const start = answerSchemas["/dashboards/draft/start"];
		const legacyDraft = {
			dashboardId: "dashboard",
			authorId: "editor",
			generation: 1,
			revision: 0,
			baseVersion: 0,
			doc: emptyDoc("Legacy draft"),
			changes: [],
			steps: 0,
		};
		expect(start.safeParse(legacyDraft).success).toBe(true);
		expect(start.safeParse({ ...legacyDraft, guardedDraftWrites: true }).success).toBe(true);
		// A source's description: a reader takes a source with one, without one, never one that is not text.
		const meta = answerSchemas["/meta"];
		const task = { name: "task", label: "Task", measures: [], dimensions: [], joins: [] };
		expect(meta.safeParse({ sources: [task] }).success).toBe(true);
		expect(meta.safeParse({ sources: [{ ...task, description: "Work." }] }).success).toBe(true);
		expect(meta.safeParse({ sources: [{ ...task, description: 5 }] }).success).toBe(false);
		const dated = { ...task, defaultTime: "task.createdAt" };
		expect(meta.safeParse({ sources: [dated] }).success).toBe(true);
		expect(meta.safeParse({ sources: [{ ...task, defaultTime: 5 }] }).success).toBe(false);
		const previousSource = meta.shape.sources.element.omit({ defaultTime: true });
		expect(previousSource.safeParse(dated).success).toBe(true);
	});

	it("accepts a preview with linked edits on both versions and validates every command", () => {
		const overlap = answerSchemas["/dashboards/draft/preview"].shape.overlaps.unwrap().element;
		const old = overlap.omit({ dropWith: true });
		const first = { commandId: "replace", widget: { id: "w1", title: "Tasks" }, parts: ["query"] };
		const linked = { ...first, dropWith: [{ commandId: "pick", parts: ["display"] }] };
		expect(old.safeParse(linked).success).toBe(true);
		expect(overlap.safeParse(first).success).toBe(true);
		expect(overlap.safeParse(linked).success).toBe(true);
		expect(overlap.safeParse({ ...linked, dropWith: [{ parts: ["display"] }] }).success).toBe(
			false,
		);
	});

	it("is the hash of the compatible answer schemas", () => {
		expect(CONTRACT_VERSION, "Set CONTRACT_VERSION in src/types/api.ts to this value.").toBe(
			fingerprint(),
		);
	});
});
