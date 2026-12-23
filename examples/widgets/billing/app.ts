import type { PGlite } from "@electric-sql/pglite";
import { deriveDashboards } from "derive-dashboards";
import { defineDashboard, defineModel } from "derive-dashboards/core";
import { hostOf } from "../host.ts";

const money = { numeric: { scale: 2, stored: "minor_units" }, unit: "USD", merge: "sum" } as const;
const model = defineModel({
	version: 1,
	sources: {
		invoice: {
			in: "main",
			key: ["id"],
			sql: `SELECT id, (ARRAY['Starter','Team','Business'])[1 + id % 3] AS plan,
				(1000 + id * 13)::bigint AS billed_cents,
				CASE WHEN id % 4 = 0 THEN 0 ELSE (1000 + id * 13)::bigint END AS paid_cents
				FROM generate_series(1, 300) AS invoices(id)`,
			dimensions: { plan: { kind: "string", column: "plan", collation: "binary", label: "Plan" } },
			measures: {
				billed: { kind: "sum", of: "billed_cents", label: "Billed", ...money },
				paid: { kind: "sum", of: "paid_cents", label: "Paid", ...money },
			},
		},
	},
});

const document = defineDashboard(model, {
	meta: { title: "Invoices" },
	widgets: {
		plans: {
			title: "By plan",
			kind: "table",
			queries: {
				main: {
					kind: "aggregate",
					source: "invoice",
					measures: [
						{ id: "billed", measure: "invoice.billed" },
						{ id: "paid", measure: "invoice.paid" },
					],
					dimensions: [{ id: "plan", member: "invoice.plan" }],
					calc: [
						{
							id: "late",
							label: "Not paid",
							format: "percent",
							formula: {
								op: "*",
								args: [
									{
										op: "/",
										args: [
											{ op: "-", args: [{ ref: "billed" }, { ref: "paid" }] },
											{ ref: "billed" },
										],
									},
									{ lit: 100 },
								],
							},
						},
					],
				},
			},
			display: { columnSettings: { late: { places: 1 } } },
		},
	},
	tabs: [{ id: "main", title: "Plans", layout: [{ widget: "plans", x: 0, y: 0, w: 8, h: 4 }] }],
});

export const billingApp = (db: PGlite) =>
	deriveDashboards({ ...hostOf(db, "billing"), model, dashboards: [{ key: "billing", document }] });
