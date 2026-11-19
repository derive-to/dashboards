import { answerSchemas } from "@derive-to/dashboards-core/schema";
import { assert, describe, expect, it } from "vitest";
import { ref } from "./drill-fixture";
import { open, post, tile } from "./drill-more-fixture";

const member = "sale.dd_bucket_qty";
const count = (v: string) => ({ t: "int", v });

describe("a table group's comparison", () => {
	it("preserves the period and the group, including rows excluded by the first measure", async () => {
		const read = await open("outcomes", "north", {
			view: { by: "comparison", member, thenBy: "sale.closedWon" },
		});
		const answer = answerSchemas["/dashboards/drill"].parse(read);
		const { view } = answer;
		expect(view.by).toBe("comparison");
		assert(view.by === "comparison");
		expect(view.thenBy?.id).toBe("sale.closedWon");
		expect(view.answer.rows).toContainEqual([
			{ mark: "all" },
			count("2"),
			count("3"),
			{ t: "decimal", v: "0.666667" },
		]);
		const at = view.answer.rows.findIndex((r) => r[0] === "2 to 5");
		const child = await post("/dashboards/drill", {
			state: {
				...answer.state,
				path: [...answer.state.path, ref(view.drill, at)],
				view: { by: "comparison", member: "sale.closedWon" },
			},
		});
		expect(child.view?.answer?.rows).toContainEqual([
			false,
			count("0"),
			count("1"),
			{ t: "decimal", v: "0.000000" },
		]);
	});

	it("ties the comparison total to every selected row of the tile", async () => {
		const t = await tile("outcomes");
		assert(t.rows);
		expect(t.rows.length).toBeGreaterThan(1);
		await Promise.all(
			t.rows.map(async ([group, ...measures]) => {
				const result = await open("outcomes", group, { view: { by: "comparison", member } });
				const value = answerSchemas["/dashboards/drill"].parse(result);
				assert(value.view.by === "comparison");
				expect(value.view.answer.rows).toContainEqual([{ mark: "all" }, ...measures]);
			}),
		);
	});

	it("refuses an unknown field in either position", async () => {
		const blocked = await open("outcomes", "north", {
			view: { by: "comparison", member: "sale.buyer" },
		});
		expect(blocked.error?.code).toBe("DRILL_UNSUPPORTED");
		const expansion = await open("outcomes", "north", {
			view: { by: "comparison", member, thenBy: "sale.buyer" },
		});
		expect(expansion.error?.code).toBe("DRILL_UNSUPPORTED");
		expect(expansion.error?.message).toContain("sale.buyer");
		const denied = await open("outcomes", "north", {
			view: { by: "comparison", member, thenBy: "sale.protectedPlan" },
		});
		expect(denied.error?.code).toBe("DRILL_UNSUPPORTED");
		expect(denied.error?.message.replace("sale.protectedPlan", "FIELD")).toBe(
			expansion.error?.message.replace("sale.buyer", "FIELD"),
		);
		expect(expansion.error?.message).not.toContain("sale.protectedPlan");
	});
});

it("keeps ten groups and accounts for every other hit exactly once", async () => {
	const t = await tile("paths");
	const state = {
		origin: { kind: "dashboard", dashboardId: "default:sales", widgetId: "paths", picks: {} },
		execution: t.drill?.execution,
		path: [],
		view: { by: "comparison", member: "hit.path" },
	};
	const answer = answerSchemas["/dashboards/drill"].parse(
		await post("/dashboards/drill", { state }),
	);
	assert(answer.view.by === "comparison");
	// 1,200 unique paths have one hit each. Ten are named, the other 1,190 belong to Other.
	const rows = answer.view.answer.rows;
	expect(rows).toHaveLength(12);
	expect(rows.slice(0, 10).map((row) => row[1])).toEqual(
		Array.from({ length: 10 }, () => count("1")),
	);
	expect(rows.slice(-2)).toEqual([
		[{ mark: "other" }, count("1190")],
		[{ mark: "all" }, count("1200")],
	]);
});
