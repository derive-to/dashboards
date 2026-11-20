// Imports the BUILT package the way a consumer would and runs it once. Works in Node, Bun and
// Deno, so CI can prove the published files load and answer in each runtime.
import {
	bucketLabel,
	defineModel,
	parseTextTime,
} from "../packages/derive-dashboards/dist/core/index.mjs";
import { evaluate } from "../packages/derive-dashboards/dist/core/oracle/index.mjs";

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
	query: { kind: "aggregate", source: "order", measures: [{ id: "m1", measure: "order.revenue" }] },
	principal: { channel: "user", viewer: { id: "u1", tenant: { org: "o1" } } },
	now: new Date(0),
	calendar: { timezone: "America/New_York", weekStart: 1, fiscalYearStartMonth: 1 },
});

const cell = result.rows[0]?.[0];
if (typeof cell !== "object" || cell === null || cell.v !== "12.35") {
	throw new Error(`Expected 12.35, got ${JSON.stringify(cell)}`);
}
console.log("The built package loads and answers: 12.35.");

/** @type {import("../packages/derive-dashboards/dist/core/index.mjs").Calendar} */
const newYork = { timezone: "America/New_York", weekStart: 1, fiscalYearStartMonth: 1 };
const secondOneAm = bucketLabel(parseTextTime("2026-11-01T06:30:00Z") ?? 0n, "hour", newYork);
if (secondOneAm !== "2026-11-01T06:00:00.000000Z") {
	throw new Error(`Expected the second 1 AM bucket, got ${secondOneAm}`);
}
console.log("Zones work: the second 1 AM on 1 Nov 2026 in New York is its own bucket.");
