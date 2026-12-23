import type { PGlite } from "@electric-sql/pglite";
import { deriveDashboards } from "derive-dashboards";
import { defineDashboard, defineModel } from "derive-dashboards/core";
import { hostOf } from "../host.ts";
import { stories, words } from "./kinds.ts";

const model = defineModel({
	version: 1,
	sources: {
		visit: {
			in: "main",
			key: ["id"],
			sql: "SELECT id FROM generate_series(1, 5000) AS visits(id)",
			dimensions: {},
			measures: { count: { kind: "count", merge: "sum", label: "Visits" } },
		},
	},
});

const kinds = [words, stories];
const document = defineDashboard(
	model,
	{
		meta: { title: "Morning" },
		widgets: {
			// Written before `text` was called that: the kind's `upgrade` reads it.
			intro: { title: "", kind: "words", queries: {}, display: { body: "What readers opened." } },
			visits: {
				title: "Visits",
				kind: "number",
				queries: {
					main: {
						kind: "aggregate",
						source: "visit",
						measures: [{ id: "n", measure: "visit.count" }],
					},
				},
			},
			city: { title: "City desk", kind: "stories", queries: {}, display: { desk: "city" } },
		},
		tabs: [
			{
				id: "main",
				title: "Today",
				layout: [
					{ widget: "intro", x: 0, y: 0, w: 12, h: 1 },
					{ widget: "visits", x: 0, y: 1, w: 3, h: 2 },
					{ widget: "city", x: 3, y: 1, w: 9, h: 5 },
				],
			},
		],
	},
	{ kinds },
);

export const newsApp = (db: PGlite) =>
	deriveDashboards({
		...hostOf(db, "news"),
		model,
		kinds,
		dashboards: [{ key: "news", document }],
	});
