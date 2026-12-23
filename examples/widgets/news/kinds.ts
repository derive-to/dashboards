import { type ColumnSetting, defineKind, isColumnSetting } from "derive-dashboards/kinds";
import { z } from "zod";

/** Words between the charts, written on the dashboard itself. */
export const words = defineKind("words", {
	label: "Words",
	title: "optional",
	options: z.object({ text: z.string().default("") }),
	queries: {},
	add: { opens: "nothing", group: "Newsroom" },
	smallest: { w: 2, h: 1 },
	start: () => ({ options: {}, size: { w: 12, h: 1 } }),
	// Until this spring the words were kept as `body`.
	upgrade: ({ body, ...now }) => (typeof body === "string" ? { text: body, ...now } : now),
});

export const DESKS = ["city", "sport", "culture"] as const;

/** A desk's stories, from the newsroom's own server. */
export const stories = defineKind("stories", {
	label: "Stories",
	options: z.object({
		desk: z.enum(DESKS).default("city"),
		columnSettings: z.record(z.string(), z.custom<ColumnSetting>(isColumnSetting)).exactOptional(),
		columnOrder: z.array(z.string()).exactOptional(),
	}),
	queries: {},
	add: { opens: "page", group: "Newsroom" },
	smallest: { w: 4, h: 3 },
	start: () => ({ title: "Stories", options: {}, size: { w: 6, h: 5 } }),
});
