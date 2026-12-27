import { MAX_DRILL_ROWS } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { open, tile } from "./drill-more-fixture";

/**
 * Every line drills fully with no setup beyond the model: rows counted without a count measure,
 * a sum's own column exact, a distinct count counted, a ratio's numerator, a change against a
 * comparison, the period before, a search, a number's buckets, and an answer too large to seal.
 */

const values = (b: Awaited<ReturnType<typeof open>>, member: string) =>
	b.view?.items?.map((i) => i.values[member]);

describe("lines a model declares no field for", () => {
	it("a sum: its rows counted, and its own column exact, labelled and typed as the line", async () => {
		const b = await open("revenue", "north");
		expect(b.summary).toMatchObject({
			value: { t: "decimal", v: "19.25" },
			itemCount: { t: "int", v: "4" },
		});
		const column = b.view?.columns?.find((c) => c.member === "sale.dd_value_revenue");
		expect(column).toMatchObject({ label: "Revenue", type: "decimal" });
		expect(values(b, "sale.dd_value_revenue")).toContainEqual({ t: "decimal", v: "1.50" });
	});

	it("a distinct count of a column no field names: counted, its values listed to nobody", async () => {
		// A count of different buyers shows how many, never who. With no dimension on the column
		// there is no member whose access could decide who reads the list, so there is no list.
		const b = await open("buyers", "north");
		expect(b.error).toMatchObject({
			code: "DRILL_UNSUPPORTED",
			message: "Its distinct field is not one the model may show.",
		});
		const counted = await open("buyers", "north", { view: { by: "breakdown" } });
		expect(counted.summary).toMatchObject({
			can: { items: { ok: false, code: "DISTINCT_HIDDEN" } },
			value: { t: "int", v: "3" },
		});
	});

	it("a ratio: its rows each flagged by the numerator, and Only the numerator's rows", async () => {
		const all = await open("winRate", "north");
		expect(all.view?.numerator).toMatchObject({
			label: "Won",
			count: { t: "int", v: "3" },
			flag: "sale.dd_flag_winRate",
		});
		expect(values(all, "sale.dd_flag_winRate")?.filter((v) => v === true)).toHaveLength(3);
		const only = await open("winRate", "north", { view: { by: "items", numerator: true } });
		expect(only.view?.items?.map((i) => i.id).toSorted()).toEqual(["s1", "s3", "s5"]);
		expect(only.view?.numerator).toMatchObject({ only: true });
	});
});

describe("a comparison", () => {
	it("breaks down the change: now, before and the change, the largest change first", async () => {
		const b = await open("weekly", "north", { view: { by: "breakdown", member: "sale.qty" } });
		expect(b.error?.code).toBe("DRILL_UNSUPPORTED");
		const won = await open("weekly", "north", {
			view: { by: "breakdown", member: "sale.dd_bucket_qty" },
		});
		expect(won.view).toMatchObject({ change: true });
		expect(won.view?.answer?.columns.map((c) => c.id)).toEqual(["d1", "m1", "c1", "c2", "c3"]);
	});

	it("opens a mark of the period before in that period's window", async () => {
		const b = await open("weekly", "north", { previous: true });
		expect(b.view?.items?.map((i) => i.id)).toEqual(["s5"]);
	});
});

describe("fields with many values", () => {
	it("offers a number by its buckets, and searches a field with more values than it draws", async () => {
		const b = await open("revenue", "north", {
			view: { by: "breakdown", member: "sale.dd_bucket_qty" },
		});
		expect(b.view?.offered?.map((f) => f.label)).toContain("Qty");
		expect(b.view?.answer?.rows.map((r) => r[0])).toEqual(["5 or more", "2 to 5", "< 2"]);
	});

	it("seals the first rows of a large answer and says why the rest do not open", async () => {
		const t = await tile("paths");
		expect(t.drill?.reason).toMatch(/Only the first rows/u);
		// The answer is sealed once, compact: far smaller than a selection sealed per row.
		expect(t.rows?.length).toBeGreaterThan(MAX_DRILL_ROWS);
		expect(t.drill?.answer.length).toBeLessThan(MAX_DRILL_ROWS * 80);
	});
});

describe("a formula that reads the whole chart", () => {
	it("opens on its Explanation, and says why it does not split by a field", async () => {
		const opened = await open("share", "north", { entry: "c1", view: { by: "breakdown" } });
		expect(opened.view?.["by"]).toBe("explanation");
		expect(opened.summary?.["can"]).toMatchObject({
			breakdown: { ok: false, code: "FORMULA_SCOPED" },
			trend: { ok: false, code: "FORMULA_SCOPED" },
			explanation: { ok: true },
		});
	});
});

describe("a Breakdown of more groups than it reads", () => {
	const byField = async (member: string) => {
		const b = await open("sites", "shop", { view: { by: "breakdown", member } });
		const drill = b.view?.drill as { closed?: unknown } | undefined;
		return { rows: b.view?.answer?.rows ?? [], closed: drill?.closed };
	};

	it("reads fifty and an Other that opens", async () => {
		const { rows, closed } = await byField("hit.path");
		expect(rows).toHaveLength(51);
		expect(closed).toBeUndefined();
	});

	it("reads ten where fifty long names are too many for Other to open", async () => {
		const { rows, closed } = await byField("hit.page");
		expect(rows).toHaveLength(11);
		expect(closed).toBeUndefined();
	});
});
