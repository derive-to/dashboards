import type { ResultCell, TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarksAbove } from "../src/drill/MarksAbove";
import {
	type MarkAbove,
	type MarksAbove as Marks,
	marksAbove,
	sizesOf,
} from "../src/drill/marks-above";
import type { OpenedMark } from "../src/drill/props";
import { DashboardsProvider } from "../src/index";
import { fakeClient } from "./fake";

afterEach(cleanup);

// A tile's marks as a row of columns over its drill's details: the picture a tile has there
// when its own chart is not drawn again (a table, a number's trend, twenty bars lying down).

type Answer = Pick<TileAnswer, "columns" | "rows" | "drill" | "time">;

const answerOf = (rows: readonly (readonly ResultCell[])[]): Answer => ({
	columns: [
		{ id: "d1", role: "dimension", label: "Reason", type: "string" },
		{ id: "m1", role: "measure", label: "Sessions", type: "int" },
	],
	rows,
	drill: { execution: "exec", answer: "reasons" },
});

const reasons = answerOf([
	["Too expensive", { t: "int", v: "40" }],
	["Missing features", { t: "int", v: "10" }],
	["Other", 20],
	[{ mark: "all" }, { t: "int", v: "70" }],
]);

const values = (a: ReturnType<typeof marksAbove>) => a?.marks.map((one) => one.value);

describe("a tile's marks as a row of columns", () => {
	it("is every row that opens, in the answer's order, each with its value as a number; a total is no mark", () => {
		expect(values(marksAbove({ answer: reasons }))).toEqual([40, 10, 20]);
	});

	it("is in the order the tile reads its marks, where its renderer says one", () => {
		const order = [{ row: 0 }, { row: 2 }, { row: 1 }];
		expect(values(marksAbove({ answer: reasons, order }))).toEqual([40, 20, 10]);
	});

	it("says which of them the drill is of, by its place in that order, and none for the whole tile", () => {
		const order = [{ row: 0 }, { row: 2 }, { row: 1 }];
		expect(marksAbove({ answer: reasons, order, mark: { row: 1 } })?.held).toBe(2);
		expect(marksAbove({ answer: reasons, order })?.held).toBeUndefined();
	});

	it("is of the line the drill is of, where the answer has several", () => {
		const two: Answer = {
			...reasons,
			columns: [...reasons.columns, { id: "m2", role: "measure", label: "Saved", type: "int" }],
			rows: [
				["Too expensive", 40, 4],
				["Other", 20, 9],
			],
		};
		expect(values(marksAbove({ answer: two, mark: { row: 0, entry: "m2" } }))).toEqual([4, 9]);
	});

	it.each([
		["one mark", [["Too expensive", 40]]],
		[
			"marks that do not differ, as a list of records that each count one",
			[
				["a@example.com", 1],
				["b@example.com", 1],
				["c@example.com", 1],
			],
		],
		[
			"no numbers",
			[
				["Too expensive", "many"],
				["Other", null],
			],
		],
		["more marks than fit", Array.from({ length: 161 }, (_v, i) => [`r${String(i)}`, i])],
	] as const)("is none for %s", (_name, rows) => {
		expect(marksAbove({ answer: answerOf(rows) })).toBeUndefined();
	});

	it("draws each column as long as its share of the longest, whichever side of nothing it is on", () => {
		const of = (value: number): MarkAbove => ({
			mark: { row: 0 },
			row: [value],
			cell: value,
			value,
		});
		expect(sizesOf([of(50), of(-100), of(0)])).toEqual([50, 100, 0]);
	});
});

const SESSIONS = { id: "m1", role: "measure", label: "Sessions", type: "int" } as const;
const EXPENSIVE: readonly ResultCell[] = ["Too expensive", { t: "int", v: "40" }];
const MISSING: readonly ResultCell[] = ["Missing features", { t: "int", v: "10" }];
const OTHER: readonly ResultCell[] = ["Other", 20];

/** The reasons as a row of columns, the second of them held: what `marksAbove` answers for them. */
const HELD_SECOND: Marks = {
	line: SESSIONS,
	marks: [
		{ mark: { row: 0, entry: undefined }, row: EXPENSIVE, cell: { t: "int", v: "40" }, value: 40 },
		{ mark: { row: 1, entry: undefined }, row: MISSING, cell: { t: "int", v: "10" }, value: 10 },
		{ mark: { row: 2, entry: undefined }, row: OTHER, cell: 20, value: 20 },
	],
	held: 1,
};

describe("the row of columns, drawn", () => {
	const draw = () => {
		const onGo = vi.fn<(mark: OpenedMark) => void>();
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<MarksAbove answer={reasons} above={HELD_SECOND} onGo={onGo} />
			</DashboardsProvider>,
		);
		return onGo;
	};

	it("is drawn from what the tile's answer gives", () => {
		expect(marksAbove({ answer: reasons, mark: { row: 1 } })).toEqual(HELD_SECOND);
	});

	it("names each mark by its groups and its value as the tile writes it", () => {
		draw();
		expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
			"Too expensive, 40",
			"Missing features, 10",
			"Other, 20",
		]);
	});

	it("marks the one the drill is of, and names it over the columns until another is pointed at", () => {
		draw();
		const held = document.querySelectorAll<HTMLElement>(".dd-drill-columns li[data-held]");
		expect([...held].map((li) => li.dataset["index"])).toEqual(["1"]);
		expect(document.querySelector(".dd-drill-trend-at")?.textContent).toBe("Missing features 10");
	});

	it("moves the drill to the mark of a column that is clicked", () => {
		const onGo = draw();
		fireEvent.click(screen.getByRole("button", { name: "Other, 20" }));
		expect(onGo).toHaveBeenCalledWith({ row: 2, entry: undefined });
	});
});
