import { describe, expect, it } from "vitest";
import { type DumbbellRow, dumbbellChart, MUTED, measure, SURFACE, type Value } from "../src/index";
import { count, env, first, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a dumbbell that a law over all data cannot say: what the key shows
// and when it is given up, what a row with a missing end draws, how a change is written in the
// tooltip and the summary, which row the summary says moved most, and when it draws zero.

const retention = measure("Retention", { percent: true, better: "up" });
const revenue = measure("Revenue", { currency: "USD" });
const ROWS: readonly DumbbellRow<Value>[] = [
	{ label: "Rose", from: 0.7, to: 0.8 },
	{ label: "Fell", from: 0.9, to: 0.6 },
	{ label: "New", from: null, to: 0.5 },
	{ label: "Gone", from: 0.4, to: null },
];
const OPTIONS = {
	measure: retention,
	fromLabel: "Last year",
	toLabel: "This year",
	sort: "given",
} as const;
const scene = dumbbellChart(ROWS, OPTIONS, env);

/** A size of change in a share, in points, with no sign: the dumbbell signs it. */
const pts = (size: number) => `${String(Math.round(size * 100))} pts`;

/** Rows at some values, each risen by a hundredth. */
const spread = (values: readonly number[]): DumbbellRow<Value>[] =>
	values.map((v, i) => ({ label: `R${String(i)}`, from: v, to: v * 1.01 }));

describe("a dumbbell", () => {
	it("names the two dots in a key, a ring then a dot, in grey: it explains shape, not colour", () => {
		expect(texts(scene, "legend")).toEqual(["Last year", "This year"]);
		const dots = of(scene, "legend", "circle").map((d) => [d.fill, d.stroke]);
		expect(dots).toEqual([
			[SURFACE, MUTED],
			[MUTED, SURFACE],
		]);
	});

	it("shows the end a row has when the other is missing, and its number", () => {
		expect(count(scene, "to")).toBe(3);
		expect(count(scene, "from")).toBe(3);
		expect(texts(scene, "value")).toEqual(["↑ 80%", "70%", "↓ 60%", "90%", "50%", "40%"]);
	});

	it("says what it shows, which row moved most, and how many rows lack an end", () => {
		expect(scene.summary).toBe(
			"Dumbbell chart of Retention, This year against Last year, 4 rows. Moved most: Fell, 90% to 60%, which is worse. No value: 2 rows with an end missing.",
		);
	});

	it("writes a change in points when told how", () => {
		const told = dumbbellChart(ROWS, { ...OPTIONS, points: pts }, env);
		expect(first(stopsOf(told)).items.map((i) => i.aside)).toEqual([undefined, "+10 pts"]);
		expect(told.summary).toContain("Moved most: Fell, 90% to 60% (−30 pts), which is worse.");
	});

	it("calls a change whose points read as none no change: no sign, no arrow, grey", () => {
		const slight = [{ label: "Slight", from: 0.5, to: 0.50004 }];
		const told = dumbbellChart(slight, { ...OPTIONS, points: pts }, env);
		expect(first(stopsOf(told)).items.map((i) => i.aside)).toEqual([undefined, "0 pts"]);
		expect(texts(told, "value")).toEqual(["50%", "50%"]);
		expect(of(told, "to", "circle").map((d) => d.fill)).toEqual([MUTED]);
		expect(told.summary).not.toContain("Moved most");
	});

	it.each([
		["says a move the better way is better", retention, ", 50% to 90%, which is better."],
		["says neither of a measure with no better way", revenue, ", $0.50 to $0.90."],
	])("%s", (_name, reads, said) => {
		const rose = [
			{ label: "Up", from: 0.5, to: 0.9 },
			{ label: "Less", from: 0.5, to: 0.6 },
		];
		expect(dumbbellChart(rose, { ...OPTIONS, measure: reads }, env).summary).toContain(said);
	});

	it("says no row moved most when every row reads as unchanged", () => {
		const still = [
			{ label: "A", from: 1000, to: 1000.002 },
			{ label: "B", from: 7, to: 7 },
		];
		const drawn = dumbbellChart(still, { ...OPTIONS, measure: revenue }, env);
		expect(drawn.summary).toBe("Dumbbell chart of Revenue, This year against Last year, 2 rows.");
		expect(texts(drawn, "value")).toEqual(["$1,000", "$1,000", "$7", "$7"]);
	});

	it("names no row as moved most when the two that moved furthest moved alike as written", () => {
		const tied = [
			{ label: "Up", from: 0.5, to: 0.8 },
			{ label: "Down", from: 0.9, to: 0.6 },
		];
		expect(dumbbellChart(tied, OPTIONS, env).summary).toBe(
			"Dumbbell chart of Retention, This year against Last year, 2 rows.",
		);
	});

	it("says of rows with no value at either end only how many there are, and that they have none", () => {
		const empty = Array.from({ length: 40 }, (_v, i) => ({
			label: `R${String(i)}`,
			from: null,
			to: null,
		}));
		expect(dumbbellChart(empty, OPTIONS, env).summary).toBe(
			"Dumbbell chart of Retention, This year against Last year, 40 rows. No value: 40 rows.",
		);
	});

	it("names the row that moved most among the rest when Other moved further", () => {
		const withOther = [
			{ label: "Other", from: 0.1, to: 0.9, other: true },
			{ label: "Up", from: 0.5, to: 0.6 },
			{ label: "Down", from: 0.5, to: 0.3 },
		];
		expect(dumbbellChart(withOther, OPTIONS, env).summary).toContain(
			"Moved most: Down, 50% to 30%",
		);
	});

	it("gives up its key before its rows, as its siblings give up a legend", () => {
		const short = dumbbellChart(ROWS.slice(0, 2), OPTIONS, sized(500, 80));
		expect([texts(short, "legend"), stopsOf(short).length]).toEqual([[], 2]);
	});

	it.each([
		["draws zero when the axis crosses it", [-40, 10, 60], 1],
		["leaves zero out when the values sit far from it", [700, 820, 900], 0],
	])("%s", (_name, values, zeros) => {
		const drawn = dumbbellChart(spread(values), { ...OPTIONS, measure: revenue }, env);
		expect(count(drawn, "zero")).toBe(zeros);
	});
});
