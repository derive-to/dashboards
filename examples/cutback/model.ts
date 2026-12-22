import { defineDashboard, defineModel } from "derive-dashboards/core";

// One row per browser and mode. Each browser's plays in a mode fall in a single hour
// in this fixture. Real first-finish and next-day flags come from the event pipeline.
const sql = `
WITH sample AS (
 SELECT id AS browser, mode,
   CASE WHEN id % 3 = 0 THEN 'Desktop' ELSE 'Mobile' END AS device,
   CASE WHEN id % 5 < 3 THEN 'Dec 21' ELSE 'Dec 22' END AS day,
   CASE WHEN id % 2 = 0 THEN '09 AM' ELSE '10 AM' END AS hour,
   CASE WHEN mode = 'Daily' THEN id * 7 ELSE id * 11 END AS n
 FROM generate_series(1,240) AS people(id)
 CROSS JOIN (VALUES ('Daily'),('Free Play')) AS modes(mode)
 WHERE (mode = 'Daily' AND id <= 130) OR (mode = 'Free Play' AND id > 65)
)
SELECT *, day || ' · ' || hour AS slot,
  1 + (n % 9) AS plays,
  (n % 9 > 0)::int AS repeaters,
  (n % 4 <> 0)::int AS newcomers,
  (n % 13 <> 0)::int AS observed,
  (n % 13 <> 0 AND n % 9 > 3)::int AS replayed,
  (n % 4 <> 0 AND day = 'Dec 21')::int AS eligible,
  (n % 4 <> 0 AND day = 'Dec 21' AND n % 8 < 3)::int AS returned,
  (n % 4 <> 0 AND day = 'Dec 21' AND n % 8 < 4)::int AS either
FROM sample`;

const sum = (of: string) =>
	({ kind: "sum", of, numeric: "float", merge: "sum", drill: false }) as const;
const field = (column: string) => ({ kind: "string", column, collation: "binary" }) as const;
export const model = defineModel({
	version: 1,
	sources: {
		plays: {
			in: "main",
			key: ["browser", "mode"],
			sql,
			dimensions: {
				mode: field("mode"),
				device: field("device"),
				day: field("day"),
				slot: field("slot"),
			},
			measures: {
				players: { kind: "count", distinct: "browser", merge: "none", drill: false },
				plays: sum("plays"),
				newcomers: sum("newcomers"),
				repeaters: sum("repeaters"),
				observed: sum("observed"),
				replayed: sum("replayed"),
				eligible: sum("eligible"),
				returned: sum("returned"),
				either: sum("either"),
			},
		},
	},
});
const audience = {
	kind: "aggregate",
	source: "plays",
	measures: [{ id: "players", measure: "plays.players" }],
} as const;
const fields = [
	"players",
	"plays",
	"newcomers",
	"repeaters",
	"observed",
	"replayed",
	"eligible",
	"returned",
	"either",
] as const;
const mode = { id: "mode", member: "plays.mode" } as const;
const main = {
	...audience,
	dimensions: [mode],
	measures: fields.map((id) => ({ id, measure: `plays.${id}` as const })),
};
const interval = (member: "plays.day" | "plays.slot") => ({
	...main,
	dimensions: [{ id: "period", member }, mode],
});

export const widgetKinds = ["mode-comparison", "mode-detail"];
export const document = defineDashboard(
	model,
	{
		meta: { title: "Cutback" },
		controls: [
			{
				id: "device",
				label: "Device",
				kind: "filter",
				member: "plays.device",
				ops: ["equals"],
				values: ["Mobile", "Desktop"],
				multi: false,
			},
		],
		widgets: {
			comparison: {
				title: "Daily vs Free Play",
				kind: "mode-comparison",
				queries: { main, audience },
			},
			days: {
				title: "By day · Eastern time",
				kind: "mode-detail",
				queries: { main: interval("plays.day") },
			},
			hours: {
				title: "By hour · Eastern time",
				kind: "mode-detail",
				queries: { main: interval("plays.slot") },
			},
		},
		tabs: [
			{
				id: "overview",
				title: "Overview",
				layout: [{ widget: "comparison", x: 0, y: 0, w: 12, h: 8 }],
			},
			{
				id: "details",
				title: "Breakdown",
				layout: [
					{ widget: "days", x: 0, y: 0, w: 12, h: 5 },
					{ widget: "hours", x: 0, y: 5, w: 12, h: 5 },
				],
			},
		],
	},
	{ widgetKinds },
);
