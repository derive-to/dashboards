import { describe, expect, it } from "vitest";
import { call } from "./fixture";

const query = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
};

describe("records in an order the host asks", () => {
	it("pages by the order, then the key, with no row twice and none skipped", async () => {
		const body = { query, order: [["status", "asc"]], limit: 2 };
		const first = await call("/query/records", "admin", body);
		const second = await call("/query/records", "admin", { ...body, after: first.body.next });
		expect(first.body.rows).toEqual([
			["done", expect.any(String)],
			["done", expect.any(String)],
		]);
		expect(second.body.rows).toEqual([["open", expect.any(String)]]);
		expect(second.body.next).toBeUndefined();
	});

	it("refuses an order by a field the viewer may not read, or one the source lacks", async () => {
		const sensitive = await call("/query/records", "admin", { query, order: [["owner", "asc"]] });
		expect(sensitive.status).toBe(403);
		const narrow = await call("/query/records", "narrow", { query, order: [["status", "asc"]] });
		expect(narrow.status).toBe(403);
		const unknown = await call("/query/records", "admin", { query, order: [["nope", "asc"]] });
		expect(unknown.status).toBe(400);
	});
});
