import type { MetaMember, MetaResponse } from "@derive-to/dashboards-core";
import { wireQuerySchema } from "@derive-to/dashboards-core/schema";
import { describe, expect, it } from "vitest";
import { starterLayout, starterMeasures } from "../src/starter-layout";

const sales: MetaMember = { id: "orders.sales", label: "Sales", type: "decimal" };
const date: MetaMember = { id: "orders.placed", label: "Order date", type: "time" };
const state: MetaMember = {
	id: "orders.state",
	label: "State",
	type: "string",
	values: ["open", "paid"],
};
function source(dimensions: MetaMember[]) {
	return { name: "orders", label: "Orders", measures: [sales], dimensions, joins: [] };
}
const range = { last: 30, unit: "day", includeCurrent: false } as const;
const charts = { line: true, bar: true };
const make = (dimensions: MetaMember[]) =>
	starterLayout({ source: source(dimensions), measure: sales }, range, charts);

describe("a new tab's suggested layout", () => {
	it("uses only the chosen measure and each eligible dimension, keeping the dashboard range", () => {
		const rows = make([date, state]);
		expect(rows.map((r) => r.widget.kind)).toEqual(["number", "line", "bar"]);
		for (const { widget } of rows) {
			expect(wireQuerySchema.safeParse(widget.queries["main"]).success).toBe(true);
			expect(widget.queries["main"]?.time?.range).toEqual(range);
		}
		expect(rows[1]).toMatchObject({ widget: { queries: { main: { time: { grain: "day" } } } } });
		expect(rows[2]).toMatchObject({
			widget: { queries: { main: { dimensions: [{ member: state.id }] } } },
		});
	});
	it("treats a date kept out of Breakdown as a date for trends", () => {
		expect(make([{ ...date, drill: false }])).toHaveLength(2);
		expect(make([date, { ...date, id: "orders.shipped", drill: false }])).toHaveLength(1);
	});
	it("uses the source's default date when two dates are eligible", () => {
		const s = {
			...source([date, { ...date, id: "orders.shipped" }]),
			defaultTime: "orders.shipped",
		};
		expect(starterLayout({ source: s, measure: sales }, range, charts)[1]).toMatchObject({
			widget: { queries: { main: { time: { dimension: s.defaultTime } } } },
		});
	});
	it("starts with a useful comparison and aligns the headline with the chart beside it", () => {
		const bare = { ...source([]), name: "bare" };
		const dated = source([date, state]);
		expect(starterMeasures({ sources: [bare, dated] })[0]?.source.name).toBe("orders");
		const rows = make([date, state]);
		expect(rows[0]?.at.h).toBe(rows[1]?.at.h);
	});
	it("offers a single figure for ambiguous dates and unsuitable breakdowns", () => {
		expect(
			make([
				date,
				{ ...date, id: "orders.shipped" },
				{ ...state, params: { key: "string" } },
				{ ...state, drill: false },
				{ ...state, values: "lookup" },
				{ ...state, values: ["same", "same"] },
			]),
		).toHaveLength(1);
	});
	it("uses table tiles for a host without chart renderers and skips measures needing parameters", () => {
		const s = source([date, state]);
		const meta: MetaResponse = {
			sources: [
				{ ...s, measures: [sales, { ...sales, id: "orders.param", params: { name: "string" } }] },
			],
		};
		expect(starterMeasures(meta)).toEqual([{ source: meta.sources[0], measure: sales }]);
		expect(
			starterLayout({ source: s, measure: sales }, range, { line: false, bar: false }).map(
				(r) => r.widget.kind,
			),
		).toEqual(["number", "table", "table"]);
	});
});
