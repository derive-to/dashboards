// Imports the BUILT package the way a consumer would and runs it once. Works in Node, Bun and
// Deno, so CI can prove the published files load and answer in each runtime.
import { defineModel, UTC_OFFSET } from "../packages/core/dist/index.mjs";
import { evaluate } from "../packages/core/dist/oracle/index.mjs";

const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		order: {
			table: "orders",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: {
				revenue: {
					kind: "sum",
					of: "cents",
					numeric: { scale: 2, stored: "minor_units" },
					merge: "sum",
				},
			},
			dimensions: {},
		},
	},
});

const result = evaluate({
	model,
	data: {
		order: [
			{ id: 1, org_id: "o1", cents: 1234 },
			{ id: 2, org_id: "o1", cents: 1 },
			{ id: 3, org_id: "o2", cents: 99 },
		],
	},
	query: { kind: "aggregate", source: "order", measures: [{ as: "m1", measure: "order.revenue" }] },
	principal: { channel: "user", viewer: { id: "u1", tenant: { org: "o1" } } },
	now: 0,
	clock: {
		calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
		offsetAt: UTC_OFFSET,
	},
});

const cell = result.rows[0]?.[0];
if (typeof cell !== "object" || cell === null || cell.v !== "12.35") {
	throw new Error(`Expected 12.35, got ${JSON.stringify(cell)}`);
}
console.log("The built package loads and answers: 12.35.");
