import { describe, expect, it } from "vitest";
import { type Model, validateModel } from "../src/index";

/**
 * A row rule or model filter is plain data: from JSON or JavaScript a typo gets past the types,
 * so `defineModel` names it rather than every request failing.
 */
function withRule(allow: object, where?: object): Model {
	return {
		version: 1,
		sources: {
			task: {
				in: "main",
				key: ["id"],
				policy: { rules: [{ allow }] },
				...(where === undefined ? {} : { where }),
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: { status: { kind: "string", column: "status", collation: "binary" } },
			},
		},
	} as unknown as Model;
}

const codes = (model: Model) => validateModel(model).map((i) => i.code);

describe("a typo in a row rule or a model filter", () => {
	it("names an operator that does not exist", () => {
		expect(codes(withRule({ column: "owner", op: "eq", viewer: "id" }))).toEqual([
			"FILTER_OP_UNKNOWN",
		]);
		const where = { member: "task.status", op: "is", values: ["open"] };
		expect(codes(withRule({ column: "owner", op: "equals", viewer: "id" }, where))).toEqual([
			"FILTER_OP_UNKNOWN",
		]);
	});

	it("names a viewer value that does not exist", () => {
		expect(codes(withRule({ column: "owner", op: "equals", viewer: "userId" }))).toEqual([
			"POLICY_VIEWER_REF_INVALID",
		]);
		expect(
			codes(withRule({ column: "region", op: "equals", viewer: "attributes.region" })),
		).toEqual([]);
	});
});
