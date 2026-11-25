import type { TileAnswer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { besideOf, marksIn } from "../src/drill/siblings";

// The marks beside the one a drill is of: what "2 of 8" counts, and where Previous and Next go.

type Answer = Pick<TileAnswer, "rows" | "drill">;

const answer: Answer = {
	rows: [
		["open", 3],
		["done", 5],
		["blocked", 1],
		[{ mark: "all" }, 9],
	],
	drill: { execution: "exec", answer: "status" },
};

describe("the marks beside a drill's own", () => {
	it("are the tile's rows that open, but the total, in the answer's order, where no order is said", () => {
		expect(marksIn(answer, "m1")).toEqual([
			{ row: 0, entry: "m1" },
			{ row: 1, entry: "m1" },
			{ row: 2, entry: "m1" },
		]);
		expect(besideOf({ answer, mark: { row: 1, entry: "m1" } })).toMatchObject({ at: 1 });
	});

	it("leave out a row the server sealed no selection for", () => {
		const closed: Answer = {
			...answer,
			drill: {
				execution: "exec",
				answer: "status",
				closed: [{ row: 1, code: "NO_FIELD", reason: "It does not open." }],
			},
		};
		expect(marksIn(closed).map((mark) => mark.row)).toEqual([0, 2]);
	});

	it("are in the order the tile's renderer reads them, where it says: bars ranked by value", () => {
		const order = [{ row: 1 }, { row: 0 }, { row: 2 }];
		const beside = besideOf({ answer, mark: { row: 0 }, order });
		expect(beside?.at).toBe(1);
		expect(beside?.list.map((mark) => mark.row)).toEqual([1, 0, 2]);
	});

	it("are of the drill's own line, where a tile has several", () => {
		const order = [
			{ row: 0, entry: "m1" },
			{ row: 0, entry: "m2" },
			{ row: 1, entry: "m1" },
			{ row: 1, entry: "m2" },
		];
		const beside = besideOf({ answer, mark: { row: 1, entry: "m2" }, order });
		expect(beside?.list).toEqual([
			{ row: 0, entry: "m2" },
			{ row: 1, entry: "m2" },
		]);
		expect(beside?.at).toBe(1);
	});

	it("are none for a mark that is not among them, or a tile with one mark", () => {
		expect(besideOf({ answer, mark: { row: { previous: 0 } } })).toBeUndefined();
		expect(
			besideOf({ answer: { ...answer, rows: [["open", 3]] }, mark: { row: 0 } }),
		).toBeUndefined();
	});
});
