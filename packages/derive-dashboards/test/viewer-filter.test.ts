import { describe, expect, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";

/** The first cell of each row of an answer, read without trusting its shape. */
const firstCells = (rows: unknown): unknown[] => {
	if (!Array.isArray(rows)) return [];
	const list: readonly unknown[] = rows;
	return list.map((row) => {
		if (!Array.isArray(row)) return undefined;
		const cells: readonly unknown[] = row;
		return cells[0];
	});
};

// A tile's own filter on the signed-in viewer ("my tasks"), bound per viewer like a row policy.
const mine = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
	filters: { member: "task.owner", op: "equals", viewer: "id" },
};

describe("a query filter on the viewer", () => {
	it("answers each viewer with their own rows, and never from another viewer's cache entry", async () => {
		const fixture = fixtureOptions();
		// The fixture marks owner sensitive; this host lets everyone read it.
		const access = { ...fixture.options.access, sensitive: () => true };
		const dash = deriveDashboards({ ...fixture.options, access, cache: { ttl: 60 } });
		const ask = (who: string) =>
			call("/query/run", who, { query: mine }, { handler: dash.handler });
		// u1 and u3 are both admins: their row policies bind alike, so only the filter tells them apart.
		const admin = await ask("admin");
		expect(admin).toMatchObject({ status: 200, body: { rows: [[{ t: "int", v: "1" }]] } });
		const narrow = await ask("narrow");
		expect(narrow).toMatchObject({ status: 200, body: { receipt: { cache: "miss" } } });
		expect(narrow.body.rows).not.toEqual(admin.body.rows);
	});

	it("orders a free query by a dimension, and refuses an id that is not its position", async () => {
		const query = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [{ id: "d1", member: "task.status" }],
			order: [{ by: "d1", dir: "desc" }],
		};
		const res = await call("/query/run", "admin", { query });
		expect(firstCells(res.body.rows)).toEqual(["open", "done"]);
		const zero = {
			...query,
			dimensions: [{ id: "d0", member: "task.status" }],
			order: [{ by: "d0", dir: "desc" as const }],
		};
		expect(await call("/query/run", "admin", { query: zero })).toMatchObject({
			status: 400,
			body: { error: { code: "QUERY_INVALID" } },
		});
	});
});
