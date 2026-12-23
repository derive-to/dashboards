import type { PGlite } from "@electric-sql/pglite";
import { defineContext, deriveDashboards } from "derive-dashboards";
import { defineDashboard, defineModel } from "derive-dashboards/core";
import { z } from "zod";
import { hostOf } from "../host.ts";
import { salesGoal, soldIn } from "./kinds.ts";

const money = { numeric: { scale: 2, stored: "minor_units" }, unit: "USD", merge: "sum" } as const;
const model = defineModel({
	version: 1,
	sources: {
		sale: {
			in: "main",
			key: ["id"],
			sql: `SELECT id, CASE WHEN id % 2 = 0 THEN (500 + id * 7)::bigint ELSE 0 END AS now_cents,
				CASE WHEN id % 2 = 1 THEN (450 + id * 7)::bigint ELSE 0 END AS then_cents
				FROM generate_series(1, 400) AS sales(id)`,
			dimensions: {},
			measures: {
				thisSeason: { kind: "sum", of: "now_cents", label: "This season", ...money },
				lastSeason: { kind: "sum", of: "then_cents", label: "Last season", ...money },
			},
		},
	},
});

const kinds = [salesGoal];
const document = defineDashboard(
	model,
	{
		meta: { title: "Season" },
		widgets: {
			goal: {
				title: "Season so far",
				kind: "sales-goal",
				queries: { sales: soldIn("sale.thisSeason"), target: soldIn("sale.lastSeason") },
			},
			open: {
				title: "Season with no goal",
				kind: "sales-goal",
				queries: { sales: soldIn("sale.thisSeason") },
			},
		},
		tabs: [
			{
				id: "main",
				title: "Season",
				layout: [
					{ widget: "goal", x: 0, y: 0, w: 4, h: 3 },
					{ widget: "open", x: 4, y: 0, w: 4, h: 3 },
				],
			},
		],
	},
	{ kinds },
);

export const goalApp = (db: PGlite) =>
	deriveDashboards({
		...hostOf(db, "goal"),
		model,
		kinds,
		context: defineContext({ schema: z.object({ shop: z.string() }).default({ shop: "Shop" }) }),
		dashboards: [{ key: "goal", document }],
	});
