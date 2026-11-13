import { describe, expect, it } from "vitest";
import { type Model, validateModel } from "../src/index";

/** The rows behind a tile are shown to everyone who sees the tile, so a records column never hides. */
const model = (dimension: Record<string, unknown>) =>
	({
		version: 1,
		tenant: { keys: ["org"] },
		sources: {
			ticket: {
				table: "ticket",
				in: "main",
				key: ["id"],
				tenant: { columns: { org: "org_id" } },
				policy: "all",
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: {
					owner: { kind: "string", column: "owner", collation: "binary", ...dimension },
				},
				records: { columns: ["owner"], order: [] },
			},
		},
	}) as unknown as Model;

describe("a records column", () => {
	it.each([
		["sensitive", { sensitive: true }],
		["hidden", { hidden: true }],
	])("is never %s", (_what, flag) => {
		expect(validateModel(model(flag)).map((i) => i.code)).toEqual(["RECORD_COLUMN_SENSITIVE"]);
	});

	it("is any other dimension", () => {
		expect(validateModel(model({}))).toEqual([]);
	});
});
