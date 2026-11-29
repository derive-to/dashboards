import type { Scene } from "@derive-to/dashboards-charts";
import {
	defineModel,
	type ResultColumn,
	resultColumns,
	type TileAnswer,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { evaluate } from "@derive-to/dashboards-core/oracle";
import { ENGLISH, NumberTile, numberTarget } from "@derive-to/dashboards-react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { levelIn } from "../src/from-answer";
import { answer, type Kind, planOf, tileEnv, tileProps } from "./answer-parts";
import { stubResizeObserver } from "./stubs";

// A level a tile reads (a bar's or a line's `around`, a scatter's `across` and `up`, an
// interval's `reference`, a number's `target`) is a calc of the tile's own query. A constant is
// a calc of a literal, and core's columns give it no unit of its own: `{ lit: 40000 }` beside a
// money measure, and `{ lit: 0.5 }` beside a rate read as a percent, are plain numbers. Such a
// level takes the reading of the values it is a level of: 40000 on a money axis is $40,000, and
// 0.5 on a rate's axis is 50%. A level that states a reading of its own (a unit, a percent, a
// duration) is read only beside values read the same way. Each answer here is core's own, from
// its in-memory oracle over a small model, never a hand-made one.

const SIZE = { width: 640, height: 320 };
const ENV = tileEnv(SIZE);

beforeAll(() => {
	stubResizeObserver(SIZE.width, SIZE.height);
});
afterEach(cleanup);

const model = defineModel({
	version: 1,
	sources: {
		deal: {
			table: "deal",
			in: "main",
			key: ["id"],
			measures: {
				revenue: { kind: "sum", of: "amount", unit: "USD", numeric: "float", merge: "sum" },
				won: { kind: "sum", of: "won", numeric: "float", merge: "sum" },
				all: { kind: "count", merge: "sum" },
				rate: {
					kind: "ratio",
					numerator: "won",
					denominator: "all",
					format: "percent",
					merge: "none",
				},
				seats: { kind: "sum", of: "seats", numeric: "float", merge: "sum" },
			},
			dimensions: {
				region: { kind: "string", column: "region", collation: "binary" },
				at: { kind: "time", column: "at", storage: "timestamptz" },
			},
		},
	},
});

const ROWS = [
	{ id: "0", region: "North", amount: 52_000, won: 1, seats: 40, at: "2026-11-10T12:00:00Z" },
	{ id: "1", region: "North", amount: 9000, won: 0, seats: 12, at: "2026-11-17T12:00:00Z" },
	{ id: "2", region: "South", amount: 31_000, won: 1, seats: 25, at: "2026-11-11T12:00:00Z" },
	{ id: "3", region: "South", amount: 8000, won: 0, seats: 30, at: "2026-11-18T12:00:00Z" },
	{ id: "4", region: "East", amount: 47_000, won: 1, seats: 18, at: "2026-11-12T12:00:00Z" },
	{ id: "5", region: "East", amount: 6000, won: 1, seats: 9, at: "2026-11-19T12:00:00Z" },
];

const NOW = new Date("2026-11-25T00:00:00Z");
const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;

/** Core's own answer to a query over the deals: its columns and the oracle's rows. */
function answered(query: WireQuery): TileAnswer {
	const result = evaluate({
		model,
		query,
		data: { deal: ROWS },
		principal: { channel: "user", viewer: { id: "u1" } },
		now: NOW,
		calendar,
	});
	return answer(resultColumns(model, query), result.rows as TileAnswer["rows"]);
}

type Calc = NonNullable<WireQuery["calc"]>[number];

/** The ids of a query's measures, in its order. */
const IDS = ["m1", "m2", "m3"] as const;

/** A query by region of its measures and one calc. */
const byRegion = (measures: string[], calc: Calc): WireQuery => ({
	kind: "aggregate",
	source: "deal",
	dimensions: [{ id: "d1", member: "deal.region" }],
	measures: measures.map((name, i) => ({ id: IDS[i] ?? "m9", measure: `deal.${name}` })),
	calc: [calc],
});

const MONEY_LEVEL: Calc = { id: "c1", label: "Plan", formula: { lit: 40_000 } };
const MONEY_STATED: Calc = { ...MONEY_LEVEL, format: "currency" };
const RATE_LEVEL: Calc = { id: "c1", label: "Bar", formula: { lit: 0.5 } };
const RATE_POINTS: Calc = { ...RATE_LEVEL, format: "percent" };
const SEATS_STATED: Calc = { id: "c1", label: "Plan", formula: { lit: 20 }, format: "duration" };

/** How the level's column of core's answer to a query reads: its unit, format, kind of percent and type. */
function readingOf(query: WireQuery) {
	const column = answered(query).columns.find((one) => one.id === "c1");
	if (column === undefined) return "no level column";
	const { unit, format, fraction, type }: ResultColumn = column;
	return { unit, format, fraction, type };
}

describe("a constant level as core answers it", () => {
	it("has no unit and no format of its own unless its calc says one, and a calc's percent is in points", () => {
		const plain = { unit: undefined, format: undefined, fraction: undefined, type: "decimal" };
		expect(readingOf(byRegion(["revenue"], MONEY_LEVEL))).toEqual(plain);
		expect(readingOf(byRegion(["revenue"], MONEY_STATED))).toEqual({
			...plain,
			format: "currency",
		});
		expect(readingOf(byRegion(["rate"], RATE_LEVEL))).toEqual(plain);
		expect(readingOf(byRegion(["rate"], RATE_POINTS))).toEqual({ ...plain, format: "percent" });
		const rate = answered(byRegion(["rate"], RATE_LEVEL)).columns.find((c) => c.id === "m1");
		expect([rate?.format, rate?.fraction]).toEqual(["percent", true]);
	});

	it("is one value in every row", () => {
		expect(levelIn(answered(byRegion(["revenue"], MONEY_LEVEL)), "c1")).toMatchObject({
			value: 40_000,
		});
	});
});

/** What a tile of a kind says under its chart for an answer and its display. */
function footnoteOf(kind: Kind, of: TileAnswer, display: Record<string, unknown>) {
	const props = { ...tileProps(of, kind), widget: { kind, title: "Deals", queries: {}, display } };
	const scene: Scene | undefined = planOf(props, kind)?.draw(ENV);
	return scene?.footnote ?? "";
}

/** A query of a value by week, and a calc. */
const weekly = (measure: string, calc: Calc): WireQuery => ({
	kind: "aggregate",
	source: "deal",
	measures: [{ id: "m1", measure: `deal.${measure}` }],
	calc: [calc],
	time: {
		dimension: "deal.at",
		range: { last: 30, unit: "day", includeCurrent: true },
		grain: "week",
	},
});

/** A scatter of regions: seats across, a second value up, and the level. */
const scatterOf = (up: string, calc: Calc) => byRegion(["seats", up], calc);

/** An interval of regions: an estimate, a low and a high, and the line. */
const intervalOf = (measure: string, calc: Calc): WireQuery => ({
	...byRegion([measure, measure, measure], calc),
});

const UNIT = /another unit/u;

describe("a level with no reading of its own", () => {
	it.each<[string, Kind, WireQuery, Record<string, unknown>]>([
		["a bar's level on a money axis", "bar", byRegion(["revenue"], MONEY_LEVEL), { around: "c1" }],
		["a bar's level on a rate's axis", "bar", byRegion(["rate"], RATE_LEVEL), { around: "c1" }],
		["a line's level on a money axis", "line", weekly("revenue", MONEY_LEVEL), { around: "c1" }],
		["a line's level on a rate's axis", "line", weekly("rate", RATE_LEVEL), { around: "c1" }],
		["a scatter's level up a rate's axis", "scatter", scatterOf("rate", RATE_LEVEL), { up: "c1" }],
		[
			"a scatter's level across a money axis",
			"scatter",
			byRegion(["revenue", "seats"], MONEY_LEVEL),
			{ across: "c1" },
		],
		[
			"an interval's line on money",
			"interval",
			intervalOf("revenue", MONEY_LEVEL),
			{ low: "m2", high: "m3", reference: "c1" },
		],
	])("is read as the axis reads: %s", (_name, kind, query, display) => {
		expect(footnoteOf(kind, answered(query), display)).not.toMatch(UNIT);
	});

	it("is read as a stated currency is, on a money axis", () => {
		expect(
			footnoteOf("bar", answered(byRegion(["revenue"], MONEY_STATED)), { around: "c1" }),
		).not.toMatch(UNIT);
	});

	it("gives a number's target the number's reading", () => {
		const of = answered({ ...byRegion(["rate"], RATE_LEVEL), dimensions: [] });
		const props = {
			...tileProps(of, "number" as Kind),
			widget: { kind: "number", title: "Win rate", queries: {}, display: { target: "c1" } },
			messages: ENGLISH,
		};
		expect(numberTarget(props)?.target.column).toMatchObject({ format: "percent", fraction: true });
		const { container } = render(<NumberTile {...props} />);
		expect(container.querySelector(".dd-number-target")?.textContent).toMatch(/of Bar 50%/u);
	});
});

describe("a level that states a reading of its own", () => {
	it.each<[string, Kind, WireQuery, Record<string, unknown>]>([
		[
			"a percent in points on a rate's axis",
			"bar",
			byRegion(["rate"], RATE_POINTS),
			{ around: "c1" },
		],
		["a duration on a money axis", "bar", byRegion(["revenue"], SEATS_STATED), { around: "c1" }],
		["a duration across seats", "scatter", scatterOf("rate", SEATS_STATED), { across: "c1" }],
		["a duration on a line of money", "line", weekly("revenue", SEATS_STATED), { around: "c1" }],
	])("is refused beside values read otherwise: %s", (_name, kind, query, display) => {
		expect(footnoteOf(kind, answered(query), display)).toMatch(UNIT);
	});

	it("gives a number no target in another reading", () => {
		const of = answered({ ...byRegion(["revenue"], SEATS_STATED), dimensions: [] });
		const props = {
			...tileProps(of, "number" as Kind),
			widget: { kind: "number", title: "Revenue", queries: {}, display: { target: "c1" } },
		};
		expect(numberTarget(props)).toBeUndefined();
	});
});
