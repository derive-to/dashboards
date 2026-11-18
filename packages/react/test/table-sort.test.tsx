import type { ResultCell, ResultColumn } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { nextSort, orderOf, type Sort, sortable, sortRows } from "../src/renderers/table-sort";

// A viewer's sort of a table, held over every order an answer's rows could come in: the rows
// sorted are the rows given, the rows that fold dimensions stay under them, a row with no value
// is last either way, and one way round is the other reversed.

const plan: ResultColumn = { id: "d1", role: "dimension", label: "Plan", type: "string" };
const revenue: ResultColumn = { id: "m1", role: "measure", label: "Revenue", type: "decimal" };
const columns = [plan, revenue];
const dec = (v: string): ResultCell => ({ t: "decimal", v });

/** Five plans: four with a value, each its own, and one with none. */
const PLANS: ResultCell[][] = [
	["Plan 10", dec("3")],
	["Plan 2", dec("1.5")],
	["plan 1", null],
	["Plan 3", dec("-2")],
	["Plan 4", dec("10")],
];
const FOLDS: ResultCell[][] = [
	[{ mark: "other" }, dec("7")],
	[{ mark: "all" }, dec("19.5")],
];

/** Every order of a list. */
const orders = <T,>(items: readonly T[]): T[][] =>
	items.length <= 1
		? [[...items]]
		: items.flatMap((item, i) =>
				orders([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
			);

const GIVEN = orders(PLANS).map((rows) => [...rows, ...FOLDS]);
const by = (id: string, way: Sort["way"]) => ({ sort: { id, way }, locale: "en-US" });
/** Each row's name; a row that folds dimensions is "fold". */
const names = (rows: readonly (readonly ResultCell[])[]) =>
	rows.map(([name]) => (typeof name === "string" ? name : "fold"));

/** The rows as sorted one way, when they are not the rows given with the folds last, in their order. */
function misplaced(rows: ResultCell[][], way: Sort["way"]) {
	const sorted = sortRows(rows, columns, by("m1", way));
	const same = sorted.length === rows.length && rows.every((cells) => sorted.includes(cells));
	const folds = sorted.slice(-2).every((cells, i) => cells === FOLDS[i]);
	return same && folds ? [] : [names(sorted)];
}

/** One order of the plans with their folds, and the plans with a total between two of them. */
const [FIRST = []] = GIVEN;
const SUBTOTALLED = [PLANS[0] ?? [], FOLDS[1] ?? [], PLANS[1] ?? []];

describe("a table's rows, sorted by a viewer", () => {
	it("are the rows given, with the rows that fold dimensions where they were, under the rest", () => {
		const off = GIVEN.flatMap((rows) => [
			...misplaced(rows, "ascending"),
			...misplaced(rows, "descending"),
		]);
		expect(off).toEqual([]);
	});

	it("by a value are in its order, exactly, a row with no value last either way, and one way is the other reversed", () => {
		const ways = GIVEN.map((rows) => ({
			up: names(sortRows(rows, columns, by("m1", "ascending"))).slice(0, 5),
			down: names(sortRows(rows, columns, by("m1", "descending"))).slice(0, 5),
		}));
		expect(new Set(ways.map((w) => w.up.join("|")))).toEqual(
			new Set(["Plan 3|Plan 2|Plan 10|Plan 4|plan 1"]),
		);
		expect(new Set(ways.map((w) => w.down.join("|")))).toEqual(
			new Set(["Plan 4|Plan 10|Plan 2|Plan 3|plan 1"]),
		);
	});

	it("by words are in the reader's order: a number inside a name counts as a number, capitals as their letters", () => {
		const up = GIVEN.map((rows) => names(sortRows(rows, columns, by("d1", "ascending"))).join("|"));
		expect(new Set(up)).toEqual(new Set(["plan 1|Plan 2|Plan 3|Plan 4|Plan 10|fold|fold"]));
	});

	it("keep the answer's order among rows that stand alike, whichever way", () => {
		const rows: ResultCell[][] = [
			["b", dec("1")],
			["a", dec("1.0")],
			["c", dec("2")],
		];
		expect(names(sortRows(rows, columns, by("m1", "ascending")))).toEqual(["b", "a", "c"]);
		expect(names(sortRows(rows, columns, by("m1", "descending")))).toEqual(["c", "b", "a"]);
	});

	it("compare exact amounts by their digits: two a float cannot tell apart are told apart", () => {
		const rows: ResultCell[][] = [
			["larger", dec("9007199254740993")],
			["smaller", dec("9007199254740992")],
		];
		expect(names(sortRows(rows, columns, by("m1", "ascending")))).toEqual(["smaller", "larger"]);
	});

	it("tell a float from the exact amount one above it, in a column that holds both", () => {
		const rows: ResultCell[][] = [
			["float", 2 ** 53],
			["exact", dec("9007199254740993")],
			["small", 0.5],
		];
		expect(names(sortRows(rows, columns, by("m1", "descending")))).toEqual([
			"exact",
			"float",
			"small",
		]);
		expect(names(sortRows(rows, columns, by("m1", "ascending")))).toEqual([
			"small",
			"float",
			"exact",
		]);
	});

	it("by a group that is a number are in the numbers' order, below zero and after the point too", () => {
		const seats: ResultColumn = { id: "d1", role: "dimension", label: "Seats", type: "number" };
		const rows: ResultCell[][] = [
			[-5, dec("1")],
			[1.5, dec("1")],
			[-10, dec("1")],
			[1.25, dec("1")],
			[10, dec("1")],
		];
		const firsts = sortRows(rows, [seats, revenue], by("d1", "ascending")).map(([first]) => first);
		expect(firsts).toEqual([-10, -5, 1.25, 1.5, 10]);
	});

	it("put a value that is not a number with the rows that have none, last either way, and sort the rest", () => {
		const rows: ResultCell[][] = [5, 1, Number.NaN, 9, 3].map((value, i) => [
			`row ${String(i)}`,
			value,
		]);
		const firsts = (way: Sort["way"]) =>
			sortRows(rows, columns, by("m1", way)).map(([, value]) => value);
		expect(firsts("descending")).toEqual([9, 5, 3, 1, Number.NaN]);
		expect(firsts("ascending")).toEqual([1, 3, 5, 9, Number.NaN]);
	});

	it("sort numbers a driver handed over as text by their size, and a text that is no number last", () => {
		const rows: ResultCell[][] = [
			["A", "10"],
			["B", "2"],
			["C", "100"],
			["D", "n/a"],
		];
		expect(names(sortRows(rows, columns, by("m1", "descending")))).toEqual(["C", "A", "B", "D"]);
		expect(names(sortRows(rows, columns, by("m1", "ascending")))).toEqual(["B", "A", "C", "D"]);
	});

	it("are named by their places in the answer, so two rows that read alike stay two rows", () => {
		const rows: ResultCell[][] = [
			["A", dec("3")],
			["A", dec("1")],
			["B", dec("2")],
			[{ mark: "all" }, dec("6")],
		];
		expect(orderOf(rows, columns, by("m1", "descending"))).toEqual([0, 2, 1, 3]);
		expect(orderOf(rows, columns, by("m1", "ascending"))).toEqual([1, 2, 0, 3]);
		expect(orderOf(rows, columns, by("d1", "ascending"))).toEqual([0, 1, 2, 3]);
		expect(orderOf(rows, columns, { sort: undefined })).toEqual([0, 1, 2, 3]);
	});

	it("are left as given with no sort, a column the answer does not have, or a subtotal between its groups", () => {
		expect(sortRows(FIRST, columns, { sort: undefined })).toBe(FIRST);
		expect(sortRows(FIRST, columns, by("gone", "ascending"))).toBe(FIRST);
		expect(sortable(SUBTOTALLED)).toBe(false);
		expect(sortRows(SUBTOTALLED, columns, by("m1", "ascending"))).toBe(SUBTOTALLED);
	});
});

describe("a click on a column's header", () => {
	it("sorts values largest first, then smallest first, then gives the answer's order back", () => {
		const first = nextSort(undefined, revenue);
		const second = nextSort(first, revenue);
		expect([first, second, nextSort(second, revenue)]).toEqual([
			{ id: "m1", way: "descending" },
			{ id: "m1", way: "ascending" },
			undefined,
		]);
	});

	it("sorts words A to Z first, and starts a column afresh when another was sorted", () => {
		expect(nextSort(undefined, plan)).toEqual({ id: "d1", way: "ascending" });
		expect(nextSort({ id: "m1", way: "ascending" }, plan)).toEqual({ id: "d1", way: "ascending" });
	});
});
