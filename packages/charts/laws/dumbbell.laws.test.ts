import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type DumbbellRow, dumbbellChart, keyOf, measure, type Value } from "../src/index";
import {
	anySlots,
	envs,
	headers,
	keyed,
	measures,
	names,
	pointsWriters,
	ROOMY,
	rowsOf,
	settled,
	values,
} from "./arbitraries";
import {
	asOrdered,
	dishonest,
	endsMissing,
	missigned,
	movedMostOff,
	offTheScale,
} from "./dumbbell-dots";
import { sized } from "./every-kind-cases";
import { countsTheRest, shownRows } from "./row-bars";
import { noValueSaid, of, stopsOf } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";
import { acrossZero } from "./scene-reads";

/**
 * A dumbbell keeps every law of a chart for any rows: none, one, more than fit, either end
 * missing or not finite, two rows with one label and no key, a row that is Other, any measure,
 * any order asked for, any names for its two ends, and changes in points or not. Its rows are
 * held to the order asked for, Other last. Besides, it draws the first rows that fit and counts the
 * rest in one line, and with room draws every one of a few rows; draws each dot at its value's
 * place on one scale shared by every row, joins two dots only where a row has both, writes no
 * lone number under its axis and no number across its zero line, arrows each row's number now
 * and colours its link and dots the way its two values went (worked out from the rows given,
 * not read back from the chart's words), grey where it went no way or its number has no room,
 * never arrows or colours a row whose two numbers read alike, writes a share's change in points
 * beside every row with both ends when told how (signed once and the way its row went, and
 * nowhere else), names the row that moved most (of two or more, never Other) better or worse
 * as its way and the better way owe, keys every hover item by its end, counts the rows with no
 * value and those with an end missing, and with no value to draw is its header alone.
 */
const rows: fc.Arbitrary<DumbbellRow<Value>[]> = keyed(
	rowsOf(
		fc.record({
			label: names,
			from: values,
			to: values,
			other: fc.constantFrom(true, false, false, false),
		}),
	),
);

const dumbbells = fc.record({
	rows,
	env: envs,
	header: headers,
	measure: measures,
	sort: fc.constantFrom("value" as const, "change" as const, "given" as const),
	slot: anySlots,
	fromLabel: names,
	toLabel: names,
	points: fc.option(pointsWriters, { nil: undefined }),
});

type Given = typeof dumbbells extends fc.Arbitrary<infer T> ? T : never;

/**
 * Dumbbells with the room the base laws give a chart (`ROOMY` by `ROOMY` or more) and a few
 * rows, five or fewer, each with a value at one end or both.
 */
const roomy = dumbbells.filter(
	({ rows: list, env }) =>
		env.width >= ROOMY &&
		env.height >= ROOMY &&
		list.length <= 5 &&
		list.every((r) => settled(r.from) !== null || settled(r.to) !== null),
);

const optionsOf = (given: Given) => ({
	...given.header,
	measure: given.measure,
	fromLabel: given.fromLabel,
	toLabel: given.toLabel,
	sort: given.sort,
	slot: given.slot,
	...(given.points === undefined ? {} : { points: given.points }),
});

const draw = (given: Given) => dumbbellChart(given.rows, optionsOf(given), given.env);

/** The rows given in the order the dumbbell owes them for the order asked for (`asOrdered`). */
const ordered = (given: Given) => asOrdered(given.rows, given.sort);

/** The rows given with what is not finite taken as missing. */
const settledRows = (given: Given) =>
	given.rows.map((r) => ({ ...r, from: settled(r.from), to: settled(r.to) }));

/** The rows given that have both ends. */
const bothEnds = (list: readonly DumbbellRow<Value>[]) =>
	list.filter((r) => settled(r.from) !== null && settled(r.to) !== null);

/** What the rows' way, arrows and colours are read by, worked out apart from the chart. */
const readOf = (given: Given) => ({
	measure: given.measure,
	points: given.points,
	slot: given.slot,
});

/** Every other row moved by a nudge too small to show, so some rows read as unchanged. */
const nudged = (list: readonly DumbbellRow<Value>[], nudge: number) =>
	list.map((r, i) => (i % 2 === 1 || r.from === null ? r : { ...r, to: r.from + nudge }));

/** The item keys a row given should have: `from` and `to`, each when that end has a value. */
const endsOf = (row: DumbbellRow<Value>) => [
	...(settled(row.from) === null ? [] : ["from"]),
	...(settled(row.to) === null ? [] : ["to"]),
];

/** Whether any row given has a finite value at either end: a dot to draw. */
const anyEnd = (list: readonly DumbbellRow<Value>[]) =>
	list.some((r) => settled(r.from) !== null || settled(r.to) !== null);

/** A dumbbell as the laws of every chart read it. */
const drawnOf = (given: Given): Drawn => ({
	env: given.env,
	draw: () => draw(given),
	settled: () => draw({ ...given, rows: settledRows(given) }),
	some: anyEnd(given.rows),
	valuesUnder: true,
});

/** Rows named as a pointer's items are keyed, "to" and "from": a row's own dots are its own still. */
const ROWS_KEYED_AS_ENDS: Given = {
	rows: [
		{ label: "to", from: 3, to: 5 },
		{ label: "from", from: 4, to: 2 },
	],
	env: sized(120, 269),
	header: {},
	measure: measure("Value"),
	sort: "given",
	slot: 0,
	fromLabel: "Before",
	toLabel: "After",
	points: undefined,
};

describe("a dumbbell", () => {
	sceneLaws(
		dumbbells.map((given) => drawnOf(given)),
		[drawnOf(ROWS_KEYED_AS_ENDS)],
	);

	it("draws the first rows that fit, and counts the rest in one line", () => {
		fc.assert(
			fc.property(dumbbells, (given) => {
				const keys = ordered(given).map((row) => keyOf(row));
				expect(countsTheRest(draw(given), keys)).toBe(true);
			}),
		);
	});

	it("draws every row of a few, each with a value, when it has the room", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				const keys = stopsOf(draw(given)).map((stop) => stop.key);
				expect(keys).toEqual(ordered(given).map((row) => keyOf(row)));
			}),
		);
	});

	it("joins two dots only where a row has both ends", () => {
		fc.assert(
			fc.property(dumbbells, (given) => {
				const scene = draw(given);
				const drawn = shownRows(ordered(given), scene).rows;
				const keys = of(scene, "link", "line").map((l) => l.key);
				expect(keys).toEqual(bothEnds(drawn).map((r) => keyOf(r)));
			}),
		);
	});

	it("keys every hover item by its end: from, then to, each when it has a value", () => {
		fc.assert(
			fc.property(dumbbells, (given) => {
				const scene = draw(given);
				const asked = shownRows(ordered(given), scene).rows.map((row) => endsOf(row));
				expect(stopsOf(scene).map((stop) => stop.items.map((i) => i.key))).toEqual(asked);
			}),
		);
	});

	it("draws each dot at its value's place, on one scale shared by every row, the one its axis numbers", () => {
		fc.assert(
			fc.property(dumbbells, (given) => {
				expect(offTheScale(draw(given), ordered(given), given.measure)).toEqual([]);
			}),
		);
	});

	it("arrows and colours each row, link and dots, the way its two values went", () => {
		fc.assert(
			fc.property(dumbbells, (given) => {
				expect(dishonest(draw(given), ordered(given), readOf(given))).toEqual([]);
			}),
		);
	});

	it("never arrows or colours a row whose two values read alike", () => {
		fc.assert(
			fc.property(dumbbells, fc.double({ min: -1e-4, max: 1e-4, noNaN: true }), (given, nudge) => {
				const still = { ...given, rows: nudged(given.rows, nudge) };
				expect(dishonest(draw(still), ordered(still), readOf(still))).toEqual([]);
			}),
		);
	});

	it("names the row that moved most, of two or more and never Other, better or worse as the way it went and the measure owe", () => {
		fc.assert(
			fc.property(dumbbells, (given) => {
				expect(movedMostOff(draw(given).summary, given.rows, readOf(given))).toEqual([]);
			}),
		);
	});

	it("writes no number across its zero line", () => {
		fc.assert(
			fc.property(dumbbells, (given) => {
				expect(acrossZero(draw(given), given.env)).toEqual([]);
			}),
		);
	});

	it("writes a share's change in points beside every row with both ends, signed once and the way it went", () => {
		fc.assert(
			fc.property(dumbbells, pointsWriters, (given, points) => {
				const told = { ...given, points };
				expect(missigned(draw(told), ordered(told), readOf(told))).toEqual([]);
			}),
		);
	});

	it("counts the rows with no value at either end, and those with one end missing, drawn or not", () => {
		fc.assert(
			fc.property(dumbbells, (given) => {
				const { summary } = draw(given);
				const said = {
					both: noValueSaid(summary, "row"),
					one: noValueSaid(summary, "row with an end missing", "rows with an end missing"),
				};
				expect(said).toEqual(endsMissing(given.rows));
			}),
		);
	});
});
