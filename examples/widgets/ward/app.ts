import type { PGlite } from "@electric-sql/pglite";
import { deriveDashboards } from "derive-dashboards";
import { defineDashboard, defineModel } from "derive-dashboards/core";
import { hostOf } from "../host.ts";
import { wardMap } from "./kinds.ts";

const model = defineModel({
	version: 1,
	sources: {
		bed: {
			in: "main",
			key: ["id"],
			sql: `SELECT id, (ARRAY['Cardiology','Maternity','Paediatrics','Surgery'])[1 + id % 4] AS ward,
				(id % 5 = 0 OR id % 12 = 1)::int AS is_free FROM generate_series(1, 80) AS beds(id)`,
			dimensions: { ward: { kind: "string", column: "ward", collation: "binary", label: "Ward" } },
			measures: {
				free: { kind: "sum", of: "is_free", numeric: "float", merge: "sum", label: "Free beds" },
			},
		},
	},
});

const kinds = [wardMap];
const document = defineDashboard(
	model,
	{
		meta: { title: "Beds" },
		widgets: {
			map: {
				title: "Free beds by ward",
				kind: "ward-map",
				display: { short: 4 },
				queries: {
					beds: {
						kind: "aggregate",
						source: "bed",
						measures: [{ id: "free", measure: "bed.free" }],
						dimensions: [{ id: "ward", member: "bed.ward" }],
					},
				},
			},
		},
		tabs: [{ id: "main", title: "Now", layout: [{ widget: "map", x: 0, y: 0, w: 6, h: 4 }] }],
	},
	{ kinds },
);

export const wardApp = (db: PGlite) =>
	deriveDashboards({
		...hostOf(db, "ward"),
		model,
		kinds,
		dashboards: [{ key: "ward", document }],
	});
