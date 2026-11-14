import { ref } from "./drill-fixture";
import type { Viewer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { dashboardTools } from "../src/mcp/index";
import { dash } from "./fixture";

/**
 * An agent drills as its person does: it takes a selection from an answer it was given and asks
 * the rows behind that mark, with the same checks, each row linked into the host's app.
 */
const admin = { id: "u1", tenant: { org: "a" }, roles: ["admin"] } satisfies Viewer;
const [query] = dashboardTools(dash, { itemLinks: { task: "https://app.test/tasks/{id}" } });

type Structured = {
	rows: unknown[][];
	drill?: { execution: string; answer: string; closed?: { row: number }[] };
};

describe("rows behind a mark, for an agent", () => {
	it("lists the items of one bar, each with its link", async () => {
		const q = {
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [{ id: "d1", member: "task.status" }],
		};
		const asked = await query?.run({ op: "ask", query: q }, admin);
		const answer = asked?.structuredContent?.["result"] as Structured;
		const at = answer.rows.findIndex((r) => r[0] === "open");
		const drill = {
			origin: { kind: "query", query: { kind: "aggregate", ...q } },
			execution: answer.drill?.execution,
			path: [ref(answer.drill, at)],
			view: { by: "items" },
		};
		const rows = await query?.run({ op: "rows", drill }, admin);
		const text = String(rows?.content.map((c) => c.text).join("\n"));
		expect(text).toContain("https://app.test/tasks/t3");
		expect(text).not.toContain("t1");
	});
});
