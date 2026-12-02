import { describe, expect, it } from "vitest";
import {
	changeOf,
	defineModel,
	type FormulaNode,
	numberWriters,
	type RefOf,
	type ResultColumn,
	resultColumns,
	shareOf,
	type WireQuery,
} from "../src/index";

/**
 * A calc that is one reference to an entry is that entry's value in some row: the group's own,
 * the total's, its bucket's or the period before's. So where it states no format of its own,
 * its column reads as the entry's does (the same unit, the same percent of one, the same
 * duration), it is no change, and one number is written the same under both columns. Checked
 * for every measure of a small world, one per way a measure's values read, in every row a
 * reference can read, and one step on: a calc that only reads such a calc. A calc that sets
 * the period before against this one stays a change, whatever it is a change of.
 */
const model = defineModel({
	version: 1,
	sources: {
		deal: {
			table: "deals",
			in: "main",
			key: ["id"],
			measures: {
				count: { kind: "count", merge: "sum" },
				wins: {
					kind: "count",
					where: { member: "deal.won", op: "equals", values: [true] },
					merge: "sum",
				},
				amount: {
					kind: "sum",
					of: "cents",
					numeric: { scale: 2, stored: "minor_units" },
					unit: "USD",
					merge: "sum",
				},
				typical: { kind: "avg", of: "cents", numeric: "float", merge: "none" },
				winRate: {
					kind: "ratio",
					numerator: "wins",
					denominator: "count",
					format: "percent",
					merge: "none",
				},
				perDeal: { kind: "ratio", numerator: "amount", denominator: "count", merge: "none" },
				wait: { kind: "percentile", of: "wait_seconds", p: 50, merge: "none", format: "duration" },
				cycle: {
					kind: "percentile",
					of: { elapsed: { start: "openedAt", end: "closedAt" } },
					p: 50,
					merge: "none",
				},
			},
			dimensions: {
				won: { kind: "boolean", column: "won" },
				openedAt: { kind: "time", column: "opened_at", storage: "timestamptz" },
				closedAt: { kind: "time", column: "closed_at", storage: "timestamptz" },
			},
		},
	},
});

const MEASURES = Object.keys(model.sources.deal.measures);
/** Every row a reference can read: the group's own, then each `of`. */
const ROWS: readonly (RefOf | undefined)[] = [undefined, "total", "bucket", "previous"];
const CASES = MEASURES.flatMap((measure) => ROWS.map((of) => ({ measure, of })));

const en = numberWriters()("en-US");
/** Numbers a column may hold: a share of one, a count, an amount, a long time. */
const VALUES = [0, 0.33, 145, 1234.5, 432_000_000_000];

/** How a column's values read. */
const reading = ({ unit, format, fraction }: ResultColumn) => ({ unit, format, fraction });

const ref = (of: RefOf | undefined, to: "m1" | "c1" = "m1"): FormulaNode =>
	of === undefined ? { ref: to } : { ref: to, of };

/** The columns of a query of one measure and these calcs, by id. */
function columnsOf(measure: string, calc: NonNullable<WireQuery["calc"]>) {
	const columns = resultColumns(model, {
		kind: "aggregate",
		source: "deal",
		measures: [{ id: "m1", measure: `deal.${measure}` }],
		calc,
		time: {
			dimension: "deal.closedAt",
			range: { last: 30, unit: "day", includeCurrent: true },
			compare: "previous_period",
		},
	});
	const at = (id: string) => {
		const column = columns.find((c) => c.id === id);
		if (column === undefined) throw new Error(`The answer has no column ${id}.`);
		return column;
	};
	return { measure: at("m1"), calc: (id: string) => at(id) };
}

describe("a calc that only reads an entry", () => {
	it.each(CASES)("reads as $measure does, of the row it reads ($of)", ({ measure, of }) => {
		const columns = columnsOf(measure, [{ id: "c1", formula: ref(of) }]);
		const calc = columns.calc("c1");
		expect(reading(calc)).toEqual(reading(columns.measure));
		// A value of another row is a value, not a change from it.
		expect(calc.signed).toBeUndefined();
		for (const value of VALUES) expect(en.text(value, calc)).toBe(en.text(value, columns.measure));
	});

	it.each(CASES)(
		"is read the same by a calc that only reads it ($measure, $of)",
		({ measure, of }) => {
			// A calc of the row's own values has a total and a bucket. One that reads the period
			// before has neither, so it is read again in its own row.
			const [first, then] = of === "previous" ? [of, undefined] : [undefined, of];
			const columns = columnsOf(measure, [
				{ id: "c1", formula: ref(first) },
				{ id: "c2", formula: ref(then, "c1") },
			]);
			expect(reading(columns.calc("c2"))).toEqual(reading(columns.measure));
			expect(columns.calc("c2").signed).toBeUndefined();
		},
	);

	it.each(MEASURES)("keeps a change of %s a change, and what only reads that change", (measure) => {
		const previous: FormulaNode = { ref: "m1", of: "previous" };
		const columns = columnsOf(measure, [
			{ id: "c1", formula: changeOf("m1"), format: "percent" },
			{ id: "c2", formula: { op: "-", args: [{ ref: "m1" }, previous] } },
			{ id: "c3", formula: { ref: "c1" } },
			{ id: "c4", formula: shareOf("m1"), format: "percent" },
		]);
		expect(columns.calc("c1")).toMatchObject({ signed: true, format: "percent" });
		expect(columns.calc("c2").signed).toBe(true);
		expect(columns.calc("c3")).toMatchObject({ signed: true, format: "percent" });
		// A share reads no other period: it is no change.
		expect(columns.calc("c4").signed).toBeUndefined();
	});

	it.each(CASES)("says its own format where it states one ($measure, $of)", ({ measure, of }) => {
		const columns = columnsOf(measure, [{ id: "c1", formula: ref(of), format: "number" }]);
		expect(reading(columns.calc("c1"))).toEqual({ format: "number" });
		expect(columns.calc("c1").signed).toBeUndefined();
	});
});
