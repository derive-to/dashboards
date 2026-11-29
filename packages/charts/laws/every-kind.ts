import {
	areaChart,
	type BarRow,
	barChart,
	columnChart,
	courseChart,
	type DumbbellRow,
	dumbbellChart,
	type Env,
	type FunnelStep,
	funnelChart,
	gridChart,
	histogramChart,
	lineChart,
	measure,
	multiplesChart,
	type Named,
	type ScatterPoint,
	type SwarmPoint,
	scatterChart,
	statChart,
	swarmChart,
	type Value,
	type WaterfallStep,
	waterfallChart,
} from "../src/index";
import { CALENDAR } from "./calendar-kind";
import { DENSITY } from "./density-kind";
import { HEADER, type Kind, months, revenue, rowKind, timeKind } from "./every-kind-cases";
import { WHOLES } from "./every-kind-wholes";
import { INTERVAL } from "./interval-kind";
import { CHORD, LOOM, PROGRESS } from "./ring-kinds";
import { SLOPE } from "./slope-kind";

// The eighteen kinds, each on one small input, for the laws every kind keeps: drawn as given,
// under any header, with every value missing, with no rows at all, with two things of one
// label, and from any list of values in any measure. The inputs are small and fixed so a failure names the kind and
// the case at once.

export { env, GERMAN, type Kind, sized } from "./every-kind-cases";

const ends = { fromLabel: "Last year", toLabel: "This year" };
/** A grid of some rows by some columns. */
const grid = (rows: readonly Named[], values: readonly (readonly Value[])[]) => ({
	rows,
	columns: (values[0] ?? []).map((_v, i) => ({ label: String(i) })),
	values,
});
const name = (i: number) => `Row ${String(i + 1)}`;

/** A stat of revenue under a title, read against February, over months. */
const stat = (title: string, e: Env) =>
	statChart(
		months([[10, 12, 15, 9]]),
		{ title, measure: revenue, value: 15, against: 12, againstLabel: "Feb" },
		e,
	);

/** A course of revenue over months, the last still running: columns, since revenue adds up. */
const COURSE = [10, 12, 15, 9];

/** A histogram's values, one missing. */
const HISTOGRAM = [1, 2, 2, 3, 3, 3, 4, 8, null];

/** A waterfall's step to a value from the one before: the opening total when there is none before. */
function step(value: Value, before: Value | undefined): WaterfallStep<Value> {
	if (before === undefined) return { label: "Start", value, kind: "total" };
	const change = value === null || before === null ? null : value - before;
	return { label: `To ${String(value)}`, value: change };
}

export const KINDS: Readonly<Record<string, Kind>> = {
	line: timeKind((t, h, e) => lineChart(t, h, e), { by: "items", count: 2 }),
	column: timeKind((t, h, e) => columnChart(t, h, e), { by: "items", count: 2 }),
	area: timeKind((t, h, e) => areaChart(t, h, e), { by: "items", count: 2 }),
	multiples: timeKind((t, h, e) => multiplesChart(t, h, e), { by: "stops", count: 8 }),
	stat: {
		// A stat's header is its title alone, which it must be given: none is an empty one.
		headed: (h, e) => stat(h.title ?? "", e),
		draw: (e) => stat("Revenue", e),
		missing: (e) =>
			statChart(
				months([[null, null]]),
				{ title: "Revenue", measure: revenue, value: null, against: 12 },
				e,
			),
		empty: (e) =>
			statChart(undefined, { title: "Revenue", measure: revenue, value: Number.NaN }, e),
		// The number is the last value, read against the first; the course is all of them.
		from: (values, of, e) =>
			statChart(
				months([values], { measure: of }),
				{ title: of.label, measure: of, value: values.at(-1) ?? null, against: values[0] ?? null },
				e,
			),
	},
	course: {
		// A course has no header: it draws and says the same under any.
		headed: (_h, e) => courseChart(months([COURSE]), {}, e),
		draw: (e) => courseChart(months([COURSE]), {}, e),
		missing: (e) => courseChart(months([[null, null]]), {}, e),
		empty: (e) => courseChart(months([[]]), {}, e),
		from: (values, of, e) => courseChart(months([values], { measure: of }), {}, e),
	},
	"ranked bars": rowKind<BarRow<Value>>(
		(rows, e, of = revenue, h = HEADER) =>
			barChart(rows, { ...h, measure: of, againstLabel: "all plans" }, e),
		[
			{ label: "Pro", value: 30, against: 20 },
			{ label: "Team", value: null },
			{ label: "Starter", value: 12, against: 20 },
		],
		{
			blank: (row) => ({ ...row, value: Number.NaN }),
			make: (value, i) => ({ label: name(i), value }),
		},
	),
	grid: {
		...rowKind<Named>(
			(rows, e, of = revenue, h = HEADER) =>
				gridChart(
					grid(
						rows,
						[
							[1, 0.8],
							[1, null],
						].slice(0, rows.length),
					),
					{ ...h, measure: of },
					e,
				),
			[{ label: "Jan" }, { label: "Feb" }],
			{ blank: (row) => row, make: (_v, i) => ({ label: name(i) }) },
		),
		// Two rows of one label by two columns: four places, each its own, one with no value.
		twins: {
			draw: (e) =>
				gridChart(
					grid(
						[
							{ label: "A", key: "first" },
							{ label: "A", key: "second" },
						],
						[
							[1, 0.8],
							[1, null],
						],
					),
					{ ...HEADER, measure: revenue },
					e,
				),
			apart: "stops",
			count: 4,
		},
		missing: (e) =>
			gridChart(grid([{ label: "Jan" }], [[null, Number.NaN]]), { ...HEADER, measure: revenue }, e),
		empty: (e) =>
			gridChart({ rows: [], columns: [], values: [] }, { ...HEADER, measure: revenue }, e),
		// One row, a column a value.
		from: (values, of, e) =>
			gridChart(grid([{ label: "Jan" }], [values]), { ...HEADER, measure: of }, e),
	},
	dumbbell: rowKind<DumbbellRow<Value>>(
		(rows, e, of = revenue, h = HEADER) => dumbbellChart(rows, { ...h, ...ends, measure: of }, e),
		[
			{ label: "Pro", from: 20, to: 30 },
			{ label: "Team", from: null, to: 12 },
			{ label: "Starter", from: 15, to: 10 },
		],
		// Each row runs from its value to a hair above it: a change too small to write.
		{
			blank: (row) => ({ ...row, from: null, to: Number.NaN }),
			make: (value, i) => ({
				label: name(i),
				from: value,
				to: value === null ? null : value * 1.000004,
			}),
		},
	),
	funnel: rowKind<FunnelStep<Value>>(
		(rows, e, of = revenue, h = HEADER) => funnelChart(rows, { ...h, measure: of }, e),
		[
			{ label: "Visited", value: 1000 },
			{ label: "Signed up", value: 300 },
			{ label: "Paid", value: null },
		],
		{
			blank: (row) => ({ ...row, value: Number.NaN }),
			make: (value, i) => ({ label: name(i), value }),
		},
	),
	waterfall: rowKind<WaterfallStep<Value>>(
		(rows, e, of = revenue, h = HEADER) => waterfallChart(rows, { ...h, measure: of }, e),
		[
			{ label: "Start", value: 100, kind: "total" },
			{ label: "New", value: 30 },
			{ label: "Lost", value: -12 },
			{ label: "Moved", value: null },
			{ label: "End", value: 118, kind: "total" },
		],
		// The first value is the opening total; each after it is reached by a change from the one before.
		{ blank: (row) => ({ ...row, value: null }), make: (value, i, all) => step(value, all[i - 1]) },
	),
	histogram: {
		headed: (h, e) => histogramChart(HISTOGRAM, { ...h, measure: revenue }, e),
		draw: (e) => histogramChart(HISTOGRAM, { ...HEADER, measure: revenue }, e),
		missing: (e) => histogramChart([null, Number.NaN], { ...HEADER, measure: revenue }, e),
		empty: (e) => histogramChart([], { ...HEADER, measure: revenue }, e),
		from: (values, of, e) => histogramChart(values, { ...HEADER, measure: of }, e),
	},
	interval: INTERVAL,
	slope: SLOPE,
	calendar: CALENDAR,
	density: DENSITY,
	chord: CHORD,
	loom: LOOM,
	progress: PROGRESS,
	...WHOLES,
	scatter: rowKind<ScatterPoint<Value>>(
		(points, e, of = revenue, h = HEADER) =>
			scatterChart(
				points,
				{
					...h,
					x: measure("Seats", e.locale === undefined ? {} : { locale: e.locale }),
					y: of,
					named: "all",
				},
				e,
			),
		[
			{ label: "Pro", x: 10, y: 30 },
			{ label: "Team", x: 20, y: null },
			{ label: "Starter", x: 5, y: 12 },
		],
		{
			blank: (point) => ({ ...point, x: null, y: Number.NaN }),
			make: (value, i) => ({ label: name(i), x: i, y: value }),
		},
	),
	swarm: {
		...rowKind<SwarmPoint<Value>>(
			(points, e, of = revenue, h = HEADER) => swarmChart(points, { ...h, measure: of }, e),
			[
				{ label: "Pro", value: 30, group: "Paid" },
				{ label: "Team", value: null, group: "Paid" },
				{ label: "Starter", value: 12, group: "Free" },
			],
			{
				blank: (point) => ({ ...point, value: Number.NaN }),
				make: (value, i) => ({ label: name(i), value }),
			},
		),
		why: { empty: "No rows", missing: "Every value is missing" },
	},
};
