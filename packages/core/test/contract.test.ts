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
	const shapes = {
		...Object.fromEntries(
			Object.entries(compatibleAnswers).map(([path, schema]) => [
				path,
				z.toJSONSchema(schema, { unrepresentable: "any" }),
			]),
		),
		"/dashboards/tiles": z.toJSONSchema(tileLineSchema, { unrepresentable: "any" }),
	};
	// Older readers already accept these optional hints on the loose drill answer objects.
	const compatible = JSON.stringify(shapes, function (this: object, key, value: unknown) {
		if (
			(key === "withoutItems" || key === "series") &&
			Object.hasOwn(this, "execution") &&
			Object.hasOwn(this, "answer")
		)
			return;
		if (key === "followingRange" && Object.hasOwn(this, "semantics")) return;
		if (key === "single" && Object.hasOwn(this, "id") && Object.hasOwn(this, "label")) return;
		return value;
	});
	return createHash("sha256").update(compatible).digest("hex").slice(0, 16);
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
	});

	it("is the hash of the compatible answer schemas", () => {
		expect(CONTRACT_VERSION, "Set CONTRACT_VERSION in src/types/api.ts to this value.").toBe(
			fingerprint(),
		);
	});
});
