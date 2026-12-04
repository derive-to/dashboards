import {
	type Cell,
	type DrillAnswer,
	type DrillCrumb,
	type DrillState,
	itemLink,
} from "@derive-to/dashboards-core";
import { ok, type ToolResult, table } from "./format";
import { callerOf, type QueryContext } from "./query";

/** A value as text: a plain value as itself, an exact number by its digits. */
const text = (cell: Cell | number): string =>
	typeof cell === "object" && cell !== null ? cell.v : String(cell);

/** One breadcrumb in words: Other only for an Other step, "not set" for a group with no value. */
function crumbText(p: DrillCrumb): string {
	if (p.parts !== undefined) return p.parts.map((q) => crumbText(q)).join(", ");
	if (p.kind === "other") return `${p.label}: Other`;
	if (p.kind === "search") return `${p.label} contains "${text(p.value ?? "")}"`;
	if (p.kind === "total") return "Total";
	return `${p.label}: ${p.value === null ? "not set" : text(p.value)}`;
}

/** What the answer is about, in one line: how many rows, behind which path. */
function heading(answer: DrillAnswer, shown: number): string {
	const where = answer.path.map((p) => crumbText(p)).join(" › ");
	return `${text(answer.summary?.itemCount ?? shown)} rows behind ${where === "" ? "the tile" : where}`;
}

/** The drill's answer, asked as the agent's person: of a dashboard's tile, or of a free query. */
function ask(
	c: QueryContext,
	drill: DrillState,
	page: { after?: string | undefined; limit?: number | undefined },
) {
	const body = {
		state: { ...drill, view: { by: "items" as const } },
		page: { limit: page.limit ?? 50, ...(page.after === undefined ? {} : { after: page.after }) },
	};
	return drill.origin.kind === "dashboard"
		? c.dashboards.api.drill({ body, ...callerOf(c) })
		: c.dashboards.api.queryDrill({ body, ...callerOf(c) });
}

/**
 * The rows behind one mark, for an agent: the same drill a person opens, with the same checks,
 * as a table of its items, each with its link in the host's app when `itemLinks` gives one.
 */
export async function drillRows(
	c: QueryContext,
	drill: DrillState,
	page: { after?: string | undefined; limit?: number | undefined },
): Promise<ToolResult> {
	const answer = await ask(c, drill, page);
	const view = answer.view.by === "items" ? answer.view : undefined;
	const items = (view?.items ?? []).map((item) => ({
		...item,
		link: item.link ?? itemLink(c.itemLinks, item),
	}));
	const columns = view?.columns ?? [];
	const labels = [...columns.map((col) => col.label), "Link"];
	const rows = items.map((item) => [
		...columns.map((col) => item.values[col.member] ?? null),
		item.link ?? "",
	]);
	return ok(`${heading(answer, items.length)}\n\n${table(labels, rows)}`, {
		...answer,
		view: { ...view, items },
	});
}
