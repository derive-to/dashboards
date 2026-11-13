import { describe, expect, it } from "vitest";
import { markedRows, type WireQuery } from "../src/index";

const n = (v: string) => ({ t: "int" as const, v });
const OTHER = { mark: "other" };
const ALL = { mark: "all" };

describe("marked rows", () => {
	it("put every row in one layout: groups, segment Other, Other, then totals, each by bucket", () => {
		const query: WireQuery = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [
				{ id: "d1", member: "task.team" },
				{ id: "d2", member: "task.priority", limit: 1, other: true },
			],
			time: {
				dimension: "task.createdAt",
				grain: "day",
				range: { last: 2, unit: "day", includeCurrent: true },
			},
		};
		const rows = markedRows(query, {
			rows: [["2026-11-11", "red", "high", n("2")]],
			// Segment Other comes in the groups' layout, null where the dimension folds.
			segmentOther: [["2026-11-11", "red", null, n("1")]],
			other: [["2026-11-11", n("4")]],
			totals: [["2026-11-11", n("7")]],
		});
		expect(rows).toEqual([
			["2026-11-11", "red", "high", n("2")],
			["2026-11-11", "red", OTHER, n("1")],
			["2026-11-11", OTHER, OTHER, n("4")],
			["2026-11-11", ALL, ALL, n("7")],
		]);
	});

	it("keep a real empty value as null, and drop a total that only repeats the one group", () => {
		const base: WireQuery = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
		};
		const grouped = { ...base, dimensions: [{ id: "d1" as const, member: "task.team" }] };
		expect(markedRows(grouped, { rows: [[null, n("3")]], totals: [[n("3")]] })).toEqual([
			[null, n("3")],
			[ALL, n("3")],
		]);
		expect(markedRows(base, { rows: [[n("3")]], totals: [[n("3")]] })).toEqual([[n("3")]]);
	});
});
