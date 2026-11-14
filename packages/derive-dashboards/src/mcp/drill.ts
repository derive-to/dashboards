import { type DrillState, itemLink } from "@derive-to/dashboards-core";
import { ok, type ToolResult, table } from "./format";
import type { QueryContext } from "./query";

/**
 * The rows behind one mark, for an agent: the same drill a person opens, with the same checks,
 * as a table of its items, each with its link in the host's app when `itemLinks` gives one.
 */
export async function drillRows(
	c: QueryContext,
	drill: DrillState,
	page: { after?: string | undefined; limit?: number | undefined },
): Promise<ToolResult> {
	const state = { ...drill, view: { by: "items" as const } };
	const body = {
		state,
		page: { limit: page.limit ?? 50, ...(page.after === undefined ? {} : { after: page.after }) },
	};
	const answer =
		drill.origin.kind === "dashboard"
			? await c.dashboards.api.drill({ body, viewer: c.viewer })
			: await c.dashboards.api.queryDrill({ body, viewer: c.viewer });
	const view = answer.view.by === "items" ? answer.view : undefined;
	const items = (view?.items ?? []).map((item) => ({ ...item, link: itemLink(c.itemLinks, item) }));
	const columns = view?.columns ?? [];
	const labels = [...columns.map((col) => col.label), "Link"];
	const rows = items.map((item) => [
		...columns.map((col) => item.values[col.member] ?? null),
		item.link ?? "",
	]);
	const head = `${String(answer.summary.itemCount ?? items.length)} rows behind ${answer.path.map((p) => `${p.label}: ${String(p.value ?? "Other")}`).join(" › ") || "the tile"}`;
	return ok(`${head}\n\n${table(labels, rows)}`, { ...answer, view: { ...view, items } });
}
