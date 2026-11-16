import { describe, expect, it } from "vitest";
import { type Model, validateModel } from "../src/index";

// A snapshot measure would answer an ordinary sum today, so the model refuses it by name.
describe("snapshot measures", () => {
	it("are refused until the engines compute the last value per partition", () => {
		const model = {
			version: 1,
			sources: {
				account: {
					table: "account",
					in: "main",
					key: ["id"],
					measures: {
						balance: {
							kind: "sum",
							of: "balance_cents",
							numeric: { scale: 2, stored: "minor_units" },
							merge: "sum",
							partitionBy: "id",
						},
					},
					dimensions: { id: { kind: "string", column: "id", collation: "binary" } },
				},
			},
		} as unknown as Model;
		const issues = validateModel(model);
		expect(issues.map((i) => i.code)).toEqual(["PARTITION_UNSUPPORTED"]);
		expect(issues[0]?.path).toEqual(["sources", "account", "measures", "balance", "partitionBy"]);
	});
});
