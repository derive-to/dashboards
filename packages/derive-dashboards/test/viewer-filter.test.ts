import { describe, expect, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";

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
});
