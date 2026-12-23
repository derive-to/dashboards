import { defineKind } from "derive-dashboards/kinds";
import { z } from "zod";

/** Every ward and its free beds, the short ones marked. */
export const wardMap = defineKind("ward-map", {
	label: "Ward map",
	options: z.object({ short: z.number().int().min(0).default(2) }),
	queries: { beds: "required" },
	add: { opens: "nothing", group: "Hospital" },
	smallest: { w: 3, h: 3 },
	start: () => ({
		title: "Free beds",
		options: {},
		size: { w: 6, h: 4 },
		queries: {
			beds: {
				kind: "aggregate",
				source: "bed",
				measures: [{ id: "free", measure: "bed.free" }],
				dimensions: [{ id: "ward", member: "bed.ward" }],
			},
		},
	}),
});
