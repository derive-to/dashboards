import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type BarRow,
	barChart,
	ChartInputError,
	type DumbbellRow,
	dumbbellChart,
	type FunnelStep,
	funnelChart,
	gridChart,
	histogramChart,
	lineChart,
	measure,
	type ScatterPoint,
	scatterChart,
	type TimeTable,
	tableMeasure,
	timeBuckets,
	type Value,
	type WaterfallStep,
	waterfallChart,
} from "../src/index";

// Law: a value a chart cannot draw is refused at its own path. Put a database string ("12.5")
// anywhere in any kind's input, and the `ChartInputError` names exactly that place, as the
// caller wrote it (`rows[3].value`, `series[1].values[0]`, `values[2][4]`), never just "value".

const env = { width: 480, height: 240, measure: tableMeasure };
const visits = measure("Visits");
const TEXT = "12.5";

/** The field a chart refused, or nothing when it drew. */
function refused(draw: () => unknown): string | undefined {
	try {
		draw();
	} catch (error) {
		if (error instanceof ChartInputError) return error.field;
		throw error;
	}
	return undefined;
}

/** `count` numbers, the one at `at` a string: input as a database driver sends it. */
const withText = (count: number, at: number): unknown[] =>
	Array.from({ length: count }, (_v, i) => (i === at ? TEXT : i + 1));

/** A place among `count` things. */
const place = (count: number) => fc.integer({ min: 0, max: count - 1 });

/** Input is typed by what a caller means to send; this law sends what a driver does send. */
const loosely = <T>(given: unknown): T => given as T;

const ROWS = 6;
const CASES: [string, (at: number) => [() => unknown, string]][] = [
	[
		"bars",
		(at) => [
			() =>
				barChart(
					withText(ROWS, at).map((value, i) =>
						loosely<BarRow>({ key: `r${i}`, label: `R${i}`, value }),
					),
					{ measure: visits },
					env,
				),
			`rows[${at}].value`,
		],
	],
	[
		"dumbbell, from",
		(at) => [
			() =>
				dumbbellChart(
					withText(ROWS, at).map((from, i) =>
						loosely<DumbbellRow>({ key: `r${i}`, label: `R${i}`, from, to: 1 }),
					),
					{ measure: visits, fromLabel: "A", toLabel: "B" },
					env,
				),
			`rows[${at}].from`,
		],
	],
	[
		"funnel",
		(at) => [
			() =>
				funnelChart(
					withText(ROWS, at).map((value, i) =>
						loosely<FunnelStep>({ key: `s${i}`, label: `S${i}`, value }),
					),
					{ measure: visits },
					env,
				),
			`steps[${at}].value`,
		],
	],
	[
		"waterfall",
		(at) => [
			() =>
				waterfallChart(
					withText(ROWS, at).map((value, i) =>
						loosely<WaterfallStep>({ key: `s${i}`, label: `S${i}`, value }),
					),
					{ measure: visits },
					env,
				),
			`steps[${at}].value`,
		],
	],
	[
		"histogram",
		(at) => [
			() => histogramChart(loosely<Value[]>(withText(ROWS, at)), { measure: visits }, env),
			`values[${at}]`,
		],
	],
	[
		"scatter, y",
		(at) => [
			() =>
				scatterChart(
					withText(ROWS, at).map((y, i) =>
						loosely<ScatterPoint>({ key: `p${i}`, label: `P${i}`, x: i, y }),
					),
					{ x: visits, y: visits },
					env,
				),
			`points[${at}].y`,
		],
	],
	[
		"grid, second row",
		(at) => [
			() =>
				gridChart(
					{
						rows: [0, 1].map((r) => ({ key: `r${r}`, label: `R${r}` })),
						columns: Array.from({ length: ROWS }, (_c, c) => ({ key: `c${c}`, label: `C${c}` })),
						values: [withText(ROWS, -1), withText(ROWS, at)].map((row) => loosely<Value[]>(row)),
					},
					{ measure: visits },
					env,
				),
			`values[1][${at}]`,
		],
	],
	[
		"line, second series",
		(at) => {
			const table: TimeTable = {
				x: timeBuckets("2026-01-01", { grain: "day", count: ROWS }),
				series: [withText(ROWS, -1), withText(ROWS, at)].map((values, s) => ({
					key: `s${s}`,
					label: `S${s}`,
					measure: visits,
					values: loosely<Value[]>(values),
				})),
			};
			return [() => lineChart(table, {}, env), `series[1].values[${at}]`];
		},
	],
];

describe("law: a refused value is named by its own path", () => {
	it.each(CASES)("%s", (_kind, make) => {
		fc.assert(
			fc.property(place(ROWS), (at) => {
				const [draw, path] = make(at);
				expect(refused(draw)).toBe(path);
			}),
			{ numRuns: 30 },
		);
	});
});
