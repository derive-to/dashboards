import type { StoredQuery, TileAnswer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { readyFrom } from "../src/kinds/rows";
import { ENGLISH } from "../src/messages";
import { receipt } from "./fake";

// The total of a query by time alone: its rows are the buckets, and none of them folds the rest,
// so the total is the one row of its whole.

const query = (more: Partial<StoredQuery> = {}): StoredQuery => ({
	kind: "aggregate",
	source: "orders",
	time: { dimension: "orders.at", grain: "week", range: { last: 2, unit: "week" }, whole: true },
	measures: [{ id: "sold", measure: "orders.count" }],
	total: true,
	...more,
});
const answer = {
	widgetId: "w",
	columns: [
		{ id: "time", role: "time", label: "Week", type: "string" },
		{ id: "m1", role: "measure", label: "Sold", type: "int" },
	],
	rows: [
		["Jan 5", 3],
		["Jan 12", 4],
	],
	whole: { rows: [[7]] },
	receipt,
} as TileAnswer;
const read = (asked: StoredQuery, of = answer) =>
	readyFrom(of, { query: asked, format: { messages: ENGLISH, locale: "en-US" } });

describe("the total of rows that are time buckets", () => {
	it("is the whole's row, by the ids the widget gives its entries", () => {
		const { rows, total } = read(query());
		expect(rows.map((row) => row.value("sold"))).toEqual([3, 4]);
		expect([total?.value("sold"), total?.text("sold"), total?.value("time")]).toEqual([
			7,
			"7",
			null,
		]);
	});

	it("is none where the query asks for no total", () => {
		expect(read(query({ total: false })).total).toBeUndefined();
	});

	it("is none where a group splits the whole", () => {
		const columns = [
			{ id: "d1", role: "dimension", label: "Plan", type: "string" } as const,
			...answer.columns,
		];
		const split = {
			...answer,
			columns,
			rows: [["Pro", "Jan 5", 3]],
			whole: { rows: [["Pro", 3]] },
		};
		const dimensions = [{ id: "plan", member: "orders.plan" }];
		expect(read(query({ dimensions }), split as TileAnswer).total).toBeUndefined();
	});
});
