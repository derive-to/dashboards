import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	barChart,
	ChartInputError,
	calendarChart,
	chordChart,
	courseChart,
	densityChart,
	dumbbellChart,
	flowChart,
	funnelChart,
	gridChart,
	histogramChart,
	lineChart,
	loomChart,
	measure,
	partsChart,
	progressChart,
	renderSvg,
	scatterChart,
	slopeChart,
	stackChart,
	swarmChart,
	type TimeTable,
	tableMeasure,
	timeBuckets,
	treemapChart,
	waterfallChart,
} from "../src/index";

// Law: a value a chart cannot draw is refused at its own path. Put text that is no number
// ("12.5 kg", "lots") anywhere in any kind's input, and the `ChartInputError` names exactly that
// place, as the caller wrote it (`rows[3].value`, `series[1].values[0]`, `values[2][4]`), never
// just "value". Decimal text, as a driver sends a numeric ("12.5"), is drawn as its number.

const env = { width: 480, height: 240, measure: tableMeasure };
const visits = measure("Visits");

/** Text that is no number: one that opens as a number does, and words alone. */
const unread = fc.constantFrom("12.5 kg", "lots", "many");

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

/** `count` numbers, the one at `at` what is sent: a string, as a database driver sends one. */
const withText = (count: number, at: number, sent: unknown): unknown[] =>
	Array.from({ length: count }, (_v, i) => (i === at ? sent : i + 1));

/** A place among `count` things. */
const place = (count: number) => fc.integer({ min: 0, max: count - 1 });

/** Input is typed by what a caller means to send; this law sends what a driver does send. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the law's point: input the types forbid
const loosely = (given: unknown): never => given as never;

const ROWS = 6;
const CASES: [string, (at: number, sent: unknown) => [() => unknown, string]][] = [
	[
		"bars",
		(at, sent) => [
			() =>
				barChart(
					withText(ROWS, at, sent).map((value, i) =>
						loosely({ key: `r${i}`, label: `R${i}`, value }),
					),
					{ measure: visits },
					env,
				),
			`rows[${at}].value`,
		],
	],
	[
		"dumbbell, from",
		(at, sent) => [
			() =>
				dumbbellChart(
					withText(ROWS, at, sent).map((from, i) =>
						loosely({ key: `r${i}`, label: `R${i}`, from, to: 1 }),
					),
					{ measure: visits, fromLabel: "A", toLabel: "B" },
					env,
				),
			`rows[${at}].from`,
		],
	],
	[
		"slope, to",
		(at, sent) => [
			() =>
				slopeChart(
					withText(ROWS, at, sent).map((to, i) =>
						loosely({ key: `r${i}`, label: `R${i}`, from: 1, to }),
					),
					{ measure: visits, fromLabel: "A", toLabel: "B" },
					env,
				),
			`rows[${at}].to`,
		],
	],
	[
		"funnel",
		(at, sent) => [
			() =>
				funnelChart(
					withText(ROWS, at, sent).map((value, i) =>
						loosely({ key: `s${i}`, label: `S${i}`, value }),
					),
					{ measure: visits },
					env,
				),
			`steps[${at}].value`,
		],
	],
	[
		"waterfall",
		(at, sent) => [
			() =>
				waterfallChart(
					withText(ROWS, at, sent).map((value, i) =>
						loosely({ key: `s${i}`, label: `S${i}`, value }),
					),
					{ measure: visits },
					env,
				),
			`steps[${at}].value`,
		],
	],
	[
		"treemap",
		(at, sent) => [
			() =>
				treemapChart(
					withText(ROWS, at, sent).map((value, i) =>
						loosely({ key: `r${i}`, label: `R${i}`, value }),
					),
					{ measure: visits },
					env,
				),
			`rows[${at}].value`,
		],
	],
	[
		"parts",
		(at, sent) => [
			() =>
				partsChart(
					withText(ROWS, at, sent).map((value, i) =>
						loosely({ key: `r${i}`, label: `R${i}`, value }),
					),
					{ measure: visits },
					env,
				),
			`rows[${at}].value`,
		],
	],
	[
		"flow",
		(at, sent) => [
			() =>
				flowChart(
					{
						links: withText(ROWS, at, sent).map((value, i) =>
							loosely({ from: "start", to: `n${i}`, value }),
						),
					},
					{ measure: visits },
					env,
				),
			`links[${at}].value`,
		],
	],
	[
		"stack, second row",
		(at, sent) => [
			() =>
				stackChart(
					{
						rows: [0, 1].map((r) => ({ key: `r${r}`, label: `R${r}` })),
						parts: Array.from({ length: ROWS }, (_p, p) => ({ key: `p${p}`, label: `P${p}` })),
						values: [withText(ROWS, -1, sent), withText(ROWS, at, sent)].map((row) => loosely(row)),
					},
					{ measure: visits },
					env,
				),
			`values[1][${at}]`,
		],
	],
	[
		"swarm",
		(at, sent) => [
			() =>
				swarmChart(
					withText(ROWS, at, sent).map((value, i) =>
						loosely({ key: `p${i}`, label: `P${i}`, value, group: `g${i % 2}` }),
					),
					{ measure: visits },
					env,
				),
			`points[${at}].value`,
		],
	],
	[
		"density",
		(at, sent) => [
			() =>
				densityChart(
					withText(ROWS, at, sent).map((value, i) =>
						loosely({ label: `P${i}`, value, group: `g${i % 2}` }),
					),
					{ measure: visits },
					env,
				),
			`points[${at}].value`,
		],
	],
	[
		"histogram",
		(at, sent) => [
			() => histogramChart(loosely(withText(ROWS, at, sent)), { measure: visits }, env),
			`values[${at}]`,
		],
	],
	[
		"scatter, y",
		(at, sent) => [
			() =>
				scatterChart(
					withText(ROWS, at, sent).map((y, i) =>
						loosely({ key: `p${i}`, label: `P${i}`, x: i, y }),
					),
					{ x: visits, y: visits },
					env,
				),
			`points[${at}].y`,
		],
	],
	[
		"grid, second row",
		(at, sent) => [
			() =>
				gridChart(
					{
						rows: [0, 1].map((r) => ({ key: `r${r}`, label: `R${r}` })),
						columns: Array.from({ length: ROWS }, (_c, c) => ({ key: `c${c}`, label: `C${c}` })),
						values: [withText(ROWS, -1, sent), withText(ROWS, at, sent)].map((row) => loosely(row)),
					},
					{ measure: visits },
					env,
				),
			`values[1][${at}]`,
		],
	],
	[
		"line, second series",
		(at, sent) => {
			const table: TimeTable = {
				x: timeBuckets("2026-01-01", { grain: "day", count: ROWS }),
				series: [withText(ROWS, -1, sent), withText(ROWS, at, sent)].map((values, s) => ({
					key: `s${s}`,
					label: `S${s}`,
					measure: visits,
					values: loosely(values),
				})),
			};
			return [() => lineChart(table, {}, env), `series[1].values[${at}]`];
		},
	],
	[
		"chord",
		(at, sent) => [
			() =>
				chordChart(
					{
						links: withText(ROWS, at, sent).map((value, i) =>
							loosely({ from: `n${i}`, to: `n${(i + 1) % ROWS}`, value }),
						),
					},
					{ measure: visits },
					env,
				),
			`links[${at}].value`,
		],
	],
	[
		"loom",
		(at, sent) => [
			() =>
				loomChart(
					{
						links: withText(ROWS, at, sent).map((value, i) =>
							loosely({ from: `n${i}`, to: `n${(i + 1) % ROWS}`, value }),
						),
					},
					{ measure: visits },
					env,
				),
			`links[${at}].value`,
		],
	],
	[
		"progress",
		(at, sent) => {
			const [value, goal] = withText(2, at % 2, sent);
			return [
				() => progressChart(loosely({ value, goal }), { measure: visits }, env),
				at % 2 === 0 ? "value" : "goal",
			];
		},
	],
	[
		"course",
		(at, sent) => {
			const table: TimeTable = {
				x: timeBuckets("2026-01-01", { grain: "day", count: ROWS }),
				series: [
					{ key: "s0", label: "S0", measure: visits, values: loosely(withText(ROWS, at, sent)) },
				],
			};
			return [() => courseChart(table, {}, env), `series[0].values[${at}]`];
		},
	],
	[
		"calendar",
		(at, sent) => {
			const table: TimeTable = {
				x: timeBuckets("2026-01-01", { grain: "day", count: ROWS }),
				series: [
					{ key: "s0", label: "S0", measure: visits, values: loosely(withText(ROWS, at, sent)) },
				],
			};
			return [() => calendarChart(table, {}, env), `series[0].values[${at}]`];
		},
	],
];

describe("law: a refused value is named by its own path", () => {
	it.each(CASES)("%s", (_kind, make) => {
		fc.assert(
			fc.property(place(ROWS), unread, (at, text) => {
				const [draw, path] = make(at, text);
				expect(refused(draw)).toBe(path);
			}),
			// Words alone in every kind, as the second value and as the first.
			{
				numRuns: 30,
				examples: [
					[1, "lots"],
					[0, "many"],
				],
			},
		);
	});
});

/** A scene as it is written: two pictures are one when their markup is. */
const markup = (draw: () => unknown) => renderSvg(loosely(draw()));

describe("law: decimal text a driver sends draws as its number", () => {
	it.each(CASES)("%s", (_kind, make) => {
		fc.assert(
			fc.property(
				place(ROWS),
				fc.integer({ min: -99_999, max: 99_999 }).filter((n) => n !== 0),
				fc.integer({ min: 0, max: 2 }),
				(at, digits, places) => {
					const value = digits / 10 ** places;
					const [asText] = make(at, String(value));
					const [asNumber] = make(at, value);
					expect(markup(asText)).toBe(markup(asNumber));
				},
			),
			{ numRuns: 30 },
		);
	});
});
