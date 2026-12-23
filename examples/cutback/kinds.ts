import { defineKind } from "derive-dashboards/kinds";
import { z } from "zod";
import { audience, interval, main } from "./queries.ts";

/** Who played which mode: grouped by mode, beside each player counted once. */
export const comparison = defineKind("mode-comparison", {
	label: "Mode comparison",
	options: z.object({}),
	queries: { main: "required", audience: "required" },
	add: { opens: "nothing" },
	smallest: { w: 6, h: 6 },
	start: () => ({
		title: "Daily vs Free Play",
		options: {},
		size: { w: 12, h: 8 },
		queries: { main, audience },
	}),
});

/** Every rate of each mode, a period a row. */
export const breakdown = defineKind("mode-detail", {
	label: "Mode breakdown",
	options: z.object({}),
	queries: { main: "required" },
	add: { opens: "nothing" },
	smallest: { w: 6, h: 3 },
	start: () => ({
		title: "By day",
		options: {},
		size: { w: 12, h: 5 },
		queries: { main: interval("plays.day") },
	}),
});
