import { defineKind, type StartAt } from "derive-dashboards/kinds";
import { z } from "zod";

/** What the shop's page tells its dashboards: which shop is open. */
export type Shop = { shop: string };

/** What was sold, against last season's sales where there is something to beat. */
export const salesGoal = defineKind("sales-goal", {
	label: "Sales goal",
	options: z.object({ cheer: z.string().max(80).exactOptional() }),
	queries: { sales: "required", target: "optional" },
	add: { opens: "page", group: "Shop" },
	smallest: { w: 3, h: 2 },
	start: ({ context, scope }: StartAt<Shop>) => ({
		title: `${context.shop} goal`,
		options: {},
		size: { w: scope.dateRange === undefined ? 4 : 6, h: 3 },
		queries: { sales: soldIn("sale.thisSeason") },
	}),
});

export function soldIn(measure: "sale.thisSeason" | "sale.lastSeason") {
	return {
		kind: "aggregate",
		source: "sale",
		measures: [{ id: "sold", measure }],
	} as const;
}
