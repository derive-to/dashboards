import { describe, expect, it } from "vitest";
import { displayIssues } from "../src/document/display";
import {
	type Doc,
	defineModel,
	documentDisplayIssues,
	editedDisplayIssues,
	emptyDoc,
} from "../src/index";
import { toolSchemas } from "../src/schema/index";

const model = defineModel({
	version: 1,
	sources: {
		offer: {
			in: "db",
			table: "offer",
			key: ["id"],
			measures: { shown: { kind: "count", merge: "sum" } },
			dimensions: {
				kind: { kind: "boolean", column: "kind" },
				coupon: { kind: "string", column: "coupon", collation: "binary" },
				plan: { kind: "string", column: "plan", collation: "binary" },
				at: { kind: "time", column: "at", storage: "timestamptz" },
			},
			drill: { prefer: ["coupon"] },
		},
	},
});

function doc(fields: string[], group = "offer.kind"): Doc {
	return {
		...emptyDoc("Offers"),
		widgets: {
			w: {
				kind: "table",
				title: "Offers",
				display: { comparisons: { Discount: fields } },
				queries: {
					main: {
						kind: "aggregate",
						source: "offer",
						dimensions: [{ id: "g", member: group }],
						measures: [{ id: "n", measure: "offer.shown" }],
					},
				},
			},
		},
	};
}

describe("comparison fields on code dashboards and edited dashboards", () => {
	it.each(["offer.unknown", "offer.shown", "offer.at", "offer.plan", "offer.kind"])(
		"refuses %s in either position",
		(field) => {
			for (const fields of [[field], ["offer.coupon", field]]) {
				expect(documentDisplayIssues(doc(fields), model)[0]).toMatchObject({
					message: expect.stringContaining(field),
					path: ["widgets", "w", "display", "comparisons", "Discount", fields.indexOf(field)],
				});
				expect(
					editedDisplayIssues(doc(["offer.coupon"]), doc(fields), model)[0]?.message,
				).toContain(field);
			}
		},
	);
	it("accepts the preferred field and catches a query edit that fixes that field", () => {
		const ok = doc(["offer.coupon"]);
		expect(documentDisplayIssues(ok, model)).toEqual([]);
		expect(
			editedDisplayIssues(ok, doc(["offer.coupon"], "offer.coupon"), model)[0]?.message,
		).toContain("offer.coupon");
	});
	it("can still edit an unrelated option on an older document", () => {
		const was = doc(["offer.unknown"]);
		const after = doc(["offer.unknown"]);
		expect(editedDisplayIssues(was, { ...after, meta: { title: "New title" } }, model)).toEqual([]);
	});
});

it("advertises and checks the same tuple lengths, text values and uniqueness in agent tools", () => {
	expect(toolSchemas().display["table"]).toMatchObject({
		properties: {
			comparisons: {
				type: "object",
				additionalProperties: {
					type: "array",
					minItems: 1,
					maxItems: 2,
					uniqueItems: true,
					items: { type: "string", pattern: "\\S" },
				},
			},
		},
	});
	const sparse: string[] = [];
	sparse[1] = "offer.plan";
	for (const fields of [sparse, [], [""], [" \t"], ["a", "a"], ["a", "b", "c"], [false]]) {
		expect(displayIssues("table", { comparisons: { Discount: fields } })).toMatchObject([
			{ path: ["comparisons", "Discount"] },
		]);
	}
	for (const fields of [["a"], ["a", "b"]])
		expect(displayIssues("table", { comparisons: { Discount: fields } })).toEqual([]);
});

it("names the available fields and gives a reason the author can act on", () => {
	const refusal = (field: string) => documentDisplayIssues(doc([field]), model)[0]?.message;
	expect(refusal("offer.cupon")).toContain("offer.coupon");
	expect(refusal("offer.at")).toMatch(/time/iu);
	expect(refusal("offer.at")).not.toContain("drill.prefer");
	expect(refusal("offer.plan")).toContain("drill.prefer");
});

it("keeps the host’s model suggestions out of a stored dashboard editor’s error", () => {
	const found = editedDisplayIssues(doc(["offer.coupon"]), doc(["offer.cupon"]), model);
	expect(found[0]?.message).toContain("offer.cupon");
	expect(found[0]?.message).not.toContain("offer.coupon");
});
