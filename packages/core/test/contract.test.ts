import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CONTRACT_VERSION } from "../src/index";
import { answerSchemas, tileLineSchema } from "../src/schema/index";

/** The contract as data: each path's answer schema, and the tiles line, as JSON Schema. */
function fingerprint(): string {
	const shapes = {
		...Object.fromEntries(
			Object.entries(answerSchemas).map(([path, schema]) => [
				path,
				z.toJSONSchema(schema, { unrepresentable: "any" }),
			]),
		),
		"/dashboards/tiles": z.toJSONSchema(tileLineSchema, { unrepresentable: "any" }),
	};
	return createHash("sha256").update(JSON.stringify(shapes)).digest("hex").slice(0, 16);
}

describe("the contract fingerprint", () => {
	it("is the hash of the answer schemas: change an answer, and change CONTRACT_VERSION to match", () => {
		expect(CONTRACT_VERSION, "Set CONTRACT_VERSION in src/types/api.ts to this value.").toBe(
			fingerprint(),
		);
	});
});
