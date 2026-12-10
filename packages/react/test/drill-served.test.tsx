import type { AnswerDrill, DrillOrigin, TileAnswer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { openServed } from "../src/drill/host";
import { localDrill, resealed } from "../src/drill/served";
import { drillFrom } from "../src/drill/state";
import { receipt } from "./fake";

// A click on a tile answered in the browser opens on the server's sealed answer at the group
// clicked, wherever the server ranked it: never at the same row number of other groups.

const ORIGIN: DrillOrigin = { kind: "dashboard", dashboardId: "d", widgetId: "w", picks: {} };
const n = (v: number) => ({ t: "int" as const, v: String(v) });

const COLUMNS: TileAnswer["columns"] = [
	{ id: "d1", role: "dimension", label: "Team", type: "string", member: "t.team" },
	{ id: "m1", role: "measure", label: "N", type: "int" },
];
const answer = (rows: TileAnswer["rows"], more: Partial<TileAnswer> = {}): TileAnswer => ({
	widgetId: "w",
	columns: COLUMNS,
	rows,
	status: "complete",
	receipt,
	...more,
});
const SEALED: AnswerDrill = { execution: "x", answer: "seal" };

/** A click on a split line's group of a local answer, as the tile's drill makes it. */
const clickOnLine = (local: TileAnswer, line: number) => {
	const drill = localDrill(local);
	if (drill.series === undefined) throw new Error("The local answer has no split lines.");
	const sealed = { ...drill.series, execution: drill.execution };
	const state = drillFrom(ORIGIN, sealed, { row: line, entry: "m1", view: { by: "trend" } });
	if (state === undefined) throw new Error("The line does not drill.");
	return { state, from: undefined, answer: local };
};

/** A click on a row of a local answer, as the tile's drill makes it. */
const clickOn = (local: TileAnswer, row: Parameters<typeof drillFrom>[2]) => {
	const state = drillFrom(ORIGIN, localDrill(local), row);
	if (state === undefined) throw new Error("The local answer does not drill there.");
	return { state, from: undefined, answer: local };
};

describe("a click on a tile answered here, opened on the server's answer", () => {
	const local = answer([
		["a", n(3)],
		["b", n(2)],
	]);

	it("opens the group clicked where the server ranked it", () => {
		const server = answer(
			[
				["c", n(9)],
				["b", n(2)],
				["a", n(3)],
			],
			{ drill: SEALED },
		);
		const click = { ...clickOn(local, { row: 1, entry: "m1" }), from: { row: 1, entry: "m1" } };
		const opened = resealed(click, ORIGIN, server);
		expect(opened?.state.path).toEqual(["seal#1"]);
		expect(opened?.state.entry).toBe("m1");
		expect(opened?.from).toEqual({ row: 1, entry: "m1" });
		const first = resealed(clickOn(local, { row: 0 }), ORIGIN, server);
		expect(first?.state.path).toEqual(["seal#2"]);
	});

	it("opens nothing where the server's answer no longer has the group", () => {
		const server = answer([["c", n(9)]], { drill: SEALED });
		expect(resealed(clickOn(local, { row: 0 }), ORIGIN, server)).toBeUndefined();
	});

	it("says the click opened nothing where the server's answer does not drill, and drops it on an answer drawn here", () => {
		const click = clickOn(local, { row: 0 });
		const missed: string[] = [];
		const host = {
			served: () => click,
			missed: (w: string) => missed.push(w),
			onDrill: () => {
				throw new Error("nothing opens");
			},
			origin: () => ORIGIN,
		} as unknown as Parameters<typeof openServed>[0];
		openServed(host, "t", answer([["a", n(3)]]));
		expect(missed).toEqual(["t"]);
		openServed(host, "t", { ...local, drill: localDrill(local) });
		expect(missed).toEqual(["t"]);
	});

	it("keeps the row of a group comparison, which has no mark of its own", () => {
		const server = answer(
			[
				["b", n(2)],
				["a", n(3)],
			],
			{ drill: SEALED },
		);
		const view = { by: "comparison" as const, member: "t.channel" };
		const opened = resealed(clickOn(local, { row: 0, view }), ORIGIN, server);
		expect(opened?.state.path).toEqual(["seal#1"]);
		expect(opened?.state.view).toEqual(view);
	});

	it("opens a row of the period before among the server's rows of that period", () => {
		const before = { rows: [["a", n(1)]] as TileAnswer["rows"], range: { from: "", to: "" } };
		const earlier = answer(local.rows, { compare: before });
		const theirs = {
			rows: [
				["z", n(5)],
				["a", n(1)],
			] as TileAnswer["rows"],
			range: { from: "", to: "" },
		};
		const drill = { ...SEALED, previous: { answer: "before" } };
		const server = answer(local.rows, { compare: theirs, drill });
		const opened = resealed(clickOn(earlier, { row: { previous: 0 } }), ORIGIN, server);
		expect(opened?.state.path).toEqual(["before#p1"]);
	});

	it("opens a split line's group among the groups the server sealed", () => {
		const columns: TileAnswer["columns"] = [
			{ id: "t", role: "time", label: "Day", type: "time" },
			...COLUMNS,
		];
		const time: TileAnswer["time"] = { grain: "day", buckets: [] };
		const lines = answer(
			[
				["2026-11-01", "a", n(1)],
				["2026-11-01", "b", n(2)],
				["2026-11-02", "a", n(3)],
			],
			{ columns, time },
		);
		// The local drill seals each line's first row, as the server does.
		expect(localDrill(lines).series?.first).toEqual([0, 1]);
		const server = answer(
			[
				["2026-11-01", "b", n(2)],
				["2026-11-01", "a", n(1)],
			],
			{ columns, time, drill: { ...SEALED, series: { answer: "lines", first: [0, 1] } } },
		);
		const opened = resealed(clickOnLine(lines, 1), ORIGIN, server);
		expect(opened?.state.path).toEqual(["lines#0"]);
		expect(opened?.state.view).toEqual({ by: "trend" });
	});

	it("opens the whole tile on the server's first view where the server lists no records of the line", () => {
		const server = answer(local.rows, { drill: { ...SEALED, withoutItems: ["m1"] } });
		const click = clickOn(local, { entry: "m1", view: { by: "items" } });
		const opened = resealed(click, ORIGIN, server);
		expect(opened?.state).toMatchObject({ path: [], entry: "m1", view: { by: "breakdown" } });
	});

	it("reads the only line of a one-line tile, which a click names none of, the same way", () => {
		const server = answer(local.rows, { drill: { ...SEALED, withoutItems: ["m1"] } });
		const opened = resealed(clickOn(local, { view: { by: "items" } }), ORIGIN, server);
		expect(opened?.state.view).toEqual({ by: "breakdown" });
		expect(opened?.state.entry).toBeUndefined();
	});

	it("opens the whole tile as it was asked: its line and view, no row", () => {
		const server = answer(local.rows, { drill: SEALED });
		const click = clickOn(local, { entry: "m1", view: { by: "items" } });
		const opened = resealed(click, ORIGIN, server);
		expect(opened?.state).toMatchObject({ path: [], entry: "m1", view: { by: "items" } });
	});
});
