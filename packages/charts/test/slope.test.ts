import { describe, expect, it } from "vitest";
import { between, seenOn } from "../laws/slope-reads";
import {
	BAD,
	type DumbbellRow,
	GOOD,
	MUTED,
	measure,
	OTHER,
	type Scene,
	type SlopeOptions,
	seriesPaint,
	slopeChart,
	type Value,
} from "../src/index";
import { env, first, inSortOrder, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a slope chart that a law over all data cannot say: what a row
// writes on each side, how equal values share a place, what a row with one value draws and
// says, where Other sits, what is kept when the rows do not all fit, what is given up as the
// width shrinks, what the summary says, and what is refused.

const users = measure("Weekly users", { whole: true });
const ROWS: readonly DumbbellRow<Value>[] = [
	{ label: "Billing", from: 1000, to: 1200 },
	{ label: "Search", from: 900, to: 950 },
	{ label: "Exports", from: 700, to: 980 },
	{ label: "Alerts", from: 500, to: 300 },
	{ label: "Reports", from: 400, to: 990 },
	{ label: "Sharing", from: null, to: 120 },
	{ label: "Imports", from: 90, to: null },
];
const OPTIONS: SlopeOptions = { measure: users, fromLabel: "Before", toLabel: "After" };
const scene = slopeChart(ROWS, OPTIONS, env);

// Vitest types its asymmetric matcher as any; toThrow reads the exception name and field.
const invalid = (field: string) =>
	expect.objectContaining({ name: "ChartInputError", field }) as Pick<Error, "name"> & {
		field: string;
	};

/** One column of a side's rows, top to bottom. */
const column = (drawn: Scene, end: "from" | "to", what: "place" | "name" | "value") =>
	seenOn(drawn, end).map((row) => row[what]);

/** Rows named R1 on, each with a value then and a value now. */
const pairs = (ends: readonly (readonly [Value, Value])[]): DumbbellRow<Value>[] =>
	ends.map(([from, to], i) => ({ label: `R${String(i + 1)}`, from, to }));

/** Twenty rows whose order now is the order then turned round. */
const TWENTY = pairs(Array.from({ length: 20 }, (_v, i) => [100 - i, 50 + i] as const));

describe("a slope chart", () => {
	it("names its two columns over them", () => {
		expect(texts(scene, "column")).toEqual(["Before", "After"]);
	});

	it("lists the left in the order then and the right in the order now, the highest first", () => {
		expect(column(scene, "from", "name")).toEqual([
			"Billing",
			"Search",
			"Exports",
			"Alerts",
			"Reports",
			"Imports",
		]);
		expect(column(scene, "to", "name")).toEqual([
			"Billing",
			"Reports",
			"Exports",
			"Search",
			"Alerts",
			"Sharing",
		]);
	});

	it("writes each row's place, name and value on both sides", () => {
		expect(column(scene, "from", "place")).toEqual(["1", "2", "3", "4", "5", "6"]);
		expect(column(scene, "from", "value")).toEqual(["1,000", "900", "700", "500", "400", "90"]);
		expect(column(scene, "to", "place")).toEqual(["1", "2", "3", "4", "5", "6"]);
		expect(column(scene, "to", "value")).toEqual(["1,200", "990", "980", "950", "300", "120"]);
	});

	it("writes on the right the places moved with an arrow, and the value's own change in grey", () => {
		const right = seenOn(scene, "to");
		expect(right.map((row) => row.moved)).toEqual(["0", "↑ 3", "0", "↓ 2", "↓ 1", undefined]);
		expect(right.map((row) => row.change)).toEqual([
			"+200",
			"+590",
			"+280",
			"+50",
			"−200",
			undefined,
		]);
	});

	it("puts the lowest value first when the measure says down is better", () => {
		const wait = measure("Wait", { whole: true, better: "down" });
		const drawn = slopeChart(ROWS, { ...OPTIONS, measure: wait }, env);
		expect(column(drawn, "to", "name")).toEqual([
			"Sharing",
			"Alerts",
			"Search",
			"Exports",
			"Reports",
			"Billing",
		]);
	});

	it("gives equal values one place, in the order given, and the next row the place after them all", () => {
		const tied = pairs([
			[50, 9],
			[70, 8],
			[70, 7],
			[90, 6],
			[20, 5],
		]);
		const drawn = slopeChart(tied, OPTIONS, env);
		expect(column(drawn, "from", "name")).toEqual(["R4", "R2", "R3", "R1", "R5"]);
		expect(column(drawn, "from", "place")).toEqual(["1", "2", "2", "4", "5"]);
	});

	it("joins a row's two places with one straight line, in the chart's colour where it moved and grey where it did not", () => {
		const links = of(scene, "link", "line");
		expect(links.map((link) => link.key).toSorted(inSortOrder)).toEqual([
			"Alerts",
			"Billing",
			"Exports",
			"Reports",
			"Search",
		]);
		const stroke = (key: string) => links.find((link) => link.key === key)?.stroke;
		expect(["Reports", "Search", "Alerts"].map((key) => stroke(key))).toEqual(
			Array.from({ length: 3 }, () => seriesPaint(0)),
		);
		expect(["Billing", "Exports"].map((key) => stroke(key))).toEqual([MUTED, MUTED]);
	});

	it("draws a row with no value on one side on the other only, with a hollow dot and the words that say so", () => {
		const hollow = (end: "from" | "to") =>
			seenOn(scene, end)
				.filter((row) => row.hollow)
				.map((row) => row.key);
		expect([hollow("from"), hollow("to")]).toEqual([["Imports"], ["Sharing"]]);
		expect(
			between(scene)
				.map((word) => [word.key, word.text])
				.toSorted(inSortOrder),
		).toEqual([
			["Imports", "not in After"],
			["Sharing", "not in Before"],
		]);
	});

	it("colours no row good or bad, whatever the measure says is better", () => {
		const better = measure("Revenue", { currency: "USD", better: "up" });
		const drawn = slopeChart(ROWS, { ...OPTIONS, measure: better }, env);
		expect(JSON.stringify(drawn)).not.toContain(GOOD);
		expect(JSON.stringify(drawn)).not.toContain(BAD);
	});

	it("never ranks Other: it sits last on both sides with no place, in Other's grey", () => {
		const rows = [{ label: "Other", from: 5000, to: 6000, other: true }, ...ROWS];
		const drawn = slopeChart(rows, OPTIONS, env);
		const last = (end: "from" | "to") => seenOn(drawn, end).at(-1);
		expect([last("from")?.name, last("from")?.place, last("from")?.paint]).toEqual([
			"Other",
			undefined,
			OTHER,
		]);
		expect([last("to")?.name, last("to")?.place, last("to")?.moved]).toEqual([
			"Other",
			undefined,
			undefined,
		]);
		expect(column(drawn, "to", "place").slice(0, 2)).toEqual(["1", "2"]);
	});

	it("keeps the rows out of focus in Other's grey, and says what is in focus", () => {
		const drawn = slopeChart(ROWS, { ...OPTIONS, focus: ["Reports"] }, env);
		const strokes = of(drawn, "link", "line").map((link) => [link.key, link.stroke]);
		expect(strokes.filter(([, stroke]) => stroke !== OTHER)).toEqual([["Reports", seriesPaint(0)]]);
		expect(drawn.summary).toContain("In focus: Reports.");
	});

	it("keeps the top places of either side when the rows do not all fit, and counts the rest where the cut is", () => {
		const drawn = slopeChart(TWENTY, OPTIONS, sized(640, 200));
		// Eight slots a side hold seven rows and the line that counts the rest: the top four then
		// and the top three now. Each side lists its own top over the line, and under it the rows
		// kept for the other side's, with the places they hold.
		expect(column(drawn, "from", "place")).toEqual(["1", "2", "3", "4", "18", "19", "20"]);
		expect(column(drawn, "to", "place")).toEqual(["1", "2", "3", "17", "18", "19", "20"]);
		expect(texts(drawn, "more")).toEqual(["and 13 more", "and 13 more"]);
		const more = first(of(drawn, "more", "text"));
		const over = seenOn(drawn, "from").filter((row) => row.y < more.y);
		expect(over.map((row) => row.place)).toEqual(["1", "2", "3", "4"]);
		expect(drawn.left?.length).toBe(13);
		expect(drawn.summary).toContain("20 rows, 7 shown");
	});

	it.each([
		["at 640 wide writes the values and the value's change", 640, [true, true, true]],
		["at 370 gives up the value's change first", 370, [true, true, false]],
		["at 300 gives up the values next", 300, [true, false, false]],
		["at 240 still writes each row's place and name", 240, [true, false, false]],
	])("%s", (_name, width, has) => {
		const drawn = slopeChart(ROWS, OPTIONS, sized(width, 320));
		const right = seenOn(drawn, "to");
		expect([
			right.every((row) => row.name !== undefined),
			right.some((row) => row.value !== undefined),
			right.some((row) => row.change !== undefined),
		]).toEqual(has);
	});

	it("cuts a name only once the values are gone", () => {
		const long = ROWS.map((row) => ({ ...row, label: `${row.label} for every workspace` }));
		const seen = [900, 640, 420, 300].map((width) => {
			const drawn = slopeChart(long, OPTIONS, sized(width, 320));
			return [
				seenOn(drawn, "to").some((row) => row.value !== undefined),
				of(drawn, "name", "text").some((name) => name.full !== undefined),
			];
		});
		expect(seen).toEqual([
			[true, false],
			[false, false],
			[false, true],
			[false, true],
		]);
	});

	it.each([
		["under 240 wide", ROWS, sized(239, 320), "Too small to draw"],
		[
			"with fewer than two rows that have both values",
			ROWS.slice(4),
			env,
			"Fewer than two rows have both values",
		],
		["with no rows", [], env, "No rows"],
		["with every value missing", pairs([[null, null]]), env, "Every value is missing"],
	])("%s is its header and one line of reason", (_name, rows, room, reason) => {
		const drawn = slopeChart(rows, { ...OPTIONS, title: "Features by use" }, room);
		expect(texts(drawn, "more")).toEqual([reason]);
		expect(stopsOf(drawn)).toEqual([]);
		expect(of(drawn, "link", "line")).toEqual([]);
	});

	it("says what it shows, who rose and fell most by places with their values, and who did not move", () => {
		expect(scene.summary).toBe(
			"Slope chart of Weekly users, 7 rows, Before to After. Rose most: Reports, 5th to 2nd (400 to 990). Fell most: Search, 2nd to 4th (900 to 950). 2 rows did not move. Not in Before: 1 row. Not in After: 1 row.",
		);
	});

	it("names no row as having risen most when the two that rose furthest rose alike", () => {
		const drawn = slopeChart(
			pairs([
				[40, 10],
				[30, 20],
				[20, 40],
				[10, 30],
			]),
			OPTIONS,
			env,
		);
		// R3 and R4 each rose two places, so neither is named; R1 alone fell three.
		expect(drawn.summary).toBe(
			"Slope chart of Weekly users, 4 rows, Before to After. Fell most: R1, 1st to 4th (40 to 10).",
		);
	});

	it("writes a share's change in points when told how, and not at all otherwise", () => {
		const share = measure("Share of use", { percent: true });
		const rows = pairs([
			[0.5, 0.4],
			[0.3, 0.45],
		]);
		const pts = (size: number) => `${String(Math.round(size * 100))} pts`;
		const changes = (drawn: Scene) => seenOn(drawn, "to").map((row) => row.change);
		expect(changes(slopeChart(rows, { ...OPTIONS, measure: share, points: pts }, env))).toEqual([
			"+15 pts",
			"−10 pts",
		]);
		expect(changes(slopeChart(rows, { ...OPTIONS, measure: share }, env))).toEqual([
			undefined,
			undefined,
		]);
	});

	it("gives a pointer one stop a row, read alone, with each side's value and place", () => {
		expect(scene.hover?.isolate).toBe(true);
		expect(stopsOf(scene).map((stop) => stop.key)).toEqual([
			"Billing",
			"Reports",
			"Exports",
			"Search",
			"Alerts",
			"Sharing",
			"Imports",
		]);
		const stop = (key: string) =>
			stopsOf(scene)
				.filter((one) => one.key === key)
				.flatMap((one) => one.items.map((item) => [item.key, item.label, item.value, item.aside]));
		expect(stop("Reports")).toEqual([
			["from", "Before", "400", "5th"],
			["to", "After", "990", "2nd"],
		]);
		expect(stop("Sharing")).toEqual([["to", "After", "120", "6th"]]);
	});

	it("keys every mark of a row by the row, so the row can be drawn alone", () => {
		const marks = [
			...of(scene, "link", "line"),
			...of(scene, "from", "circle"),
			...of(scene, "to", "circle"),
			...of(scene, "name", "text"),
		].filter((mark) => mark.key === "Reports");
		expect(marks.map((mark) => mark.kind).toSorted()).toEqual([
			"circle",
			"circle",
			"line",
			"text",
			"text",
		]);
	});

	it.each([
		["a measure left out", { fromLabel: "Before", toLabel: "After" }, "measure"],
		["the name of the left column left out", { measure: users, toLabel: "After" }, "fromLabel"],
		["the name of the right column left out", { measure: users, fromLabel: "Before" }, "toLabel"],
		["a key it does not take", { ...OPTIONS, sort: "value" }, "options.sort"],
		["a row in focus that is no row", { ...OPTIONS, focus: ["Serach"] }, "focus[0]"],
		["a palette place past the palette", { ...OPTIONS, slot: 9 }, "slot"],
	])("refuses %s, at its path", (_name, options, field) => {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- what a JavaScript caller may send
		const given = options as SlopeOptions;
		expect(() => slopeChart(ROWS, given, env)).toThrow(invalid(field));
	});

	it("refuses a value that is no finite number, at its path", () => {
		const rows = [...ROWS, { label: "Endless", from: 1, to: Number.POSITIVE_INFINITY }];
		expect(() => slopeChart(rows, OPTIONS, env)).toThrow(invalid("rows[7].to"));
	});
});
