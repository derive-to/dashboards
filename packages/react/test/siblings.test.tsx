import type { TileAnswer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { besideOf, marksIn } from "../src/drill/siblings";

// The marks beside the one a drill is of: what "2 of 8" counts, and where Previous and Next go.

type Answer = Pick<TileAnswer, "rows" | "drill" | "whole">;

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

	it("count a mark the renderer reads twice once: a segment and its legend row", () => {
		const order = [{ row: 0 }, { row: 1 }, { row: 0 }, { row: 1 }, { row: 2 }];
		const beside = besideOf({ answer, mark: { row: 1 }, order });
		expect(beside?.list.map((mark) => mark.row)).toEqual([0, 1, 2]);
		expect(beside?.at).toBe(1);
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

// A tile over time and the whole (`time.whole`): its rows are a group's weeks, and its whole's
// rows each group over the range. A table draws the whole's rows; a number its one row.
const agents: Answer = {
	rows: [
		["2026-09-07", "Dana", 5],
		["2026-09-07", "Ravi", 2],
		["2026-09-14", "Dana", 7],
		["2026-09-14", "Ravi", 1],
	],
	whole: {
		rows: [
			["Dana", 12],
			["Ravi", 3],
			[{ mark: "all" }, 15],
		],
	},
	drill: { execution: "exec", answer: "agents", whole: { answer: "agents-whole" } },
};

describe("the marks beside a drill's own, of a tile over time and the whole", () => {
	it("are the whole's rows that open, but the total, for a row of a whole of several: a table's rows", () => {
		const beside = besideOf({ answer: agents, mark: { row: { whole: 1 } } });
		expect(beside?.list.map((mark) => mark.row)).toEqual([{ whole: 0 }, { whole: 1 }]);
		expect(beside?.at).toBe(1);
	});

	it("leave out a row of the whole the server sealed no selection for", () => {
		const closed: Answer = {
			...agents,
			whole: {
				rows: [
					["Dana", 12],
					["Ravi", 3],
					["Sam", 4],
				],
			},
			drill: {
				execution: "exec",
				answer: "agents",
				whole: {
					answer: "agents-whole",
					closed: [{ row: 1, code: "NO_FIELD", reason: "It does not open." }],
				},
			},
		};
		const beside = besideOf({ answer: closed, mark: { row: { whole: 2 } } });
		expect(beside?.list.map((mark) => mark.row)).toEqual([{ whole: 0 }, { whole: 2 }]);
	});

	it("are the rows for a mark that is a row: a bucket is beside the buckets", () => {
		const beside = besideOf({ answer: agents, mark: { row: 2 } });
		expect(beside?.list.map((mark) => mark.row)).toEqual([0, 1, 2, 3]);
		expect(beside?.at).toBe(2);
	});

	it("are none for the one row of a whole: a number's headline is beside none of its weeks", () => {
		const number: Answer = {
			rows: [
				["2026-09-07", 7],
				["2026-09-14", 8],
			],
			whole: { rows: [[15]] },
			drill: { execution: "exec", answer: "tickets", whole: { answer: "tickets-whole" } },
		};
		expect(besideOf({ answer: number, mark: { row: { whole: 0 } } })).toBeUndefined();
		expect(besideOf({ answer: number, mark: { row: 1 } })?.at).toBe(1);
	});
});
