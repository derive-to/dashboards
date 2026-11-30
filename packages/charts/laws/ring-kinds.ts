import {
	type ChordData,
	chordChart,
	type Env,
	type Header,
	loomChart,
	type Measure,
	progressChart,
	type Value,
} from "../src/index";
import { HEADER, type Kind, revenue } from "./every-kind-cases";

// The chord, the loom and the progress ring, each on one small input, for the laws every kind
// keeps (`every-kind.ts`): revenue moving among three plans, one move with no value and one plan
// keeping some of its own; and a progress ring of revenue against its goal. Made from a list of
// values, the ring charts are a chain of plans each passing its value to the next, and the
// progress ring reads the last value against the first.

/** Revenue moving among three plans, one move with no value, and what stayed on the team plan. */
const PLANS: ChordData<Value> = {
	links: [
		{ from: "starter", to: "team", value: 30 },
		{ from: "team", to: "starter", value: 8 },
		{ from: "team", to: "pro", value: 12 },
		{ from: "pro", to: "team", value: null },
		{ from: "team", to: "team", value: 50 },
	],
	nodes: [
		{ key: "starter", label: "Starter" },
		{ key: "team", label: "Team" },
		{ key: "pro", label: "Pro" },
	],
};

/** Two things of one label and different keys, each passing some to the other. */
const TWINS: ChordData<Value> = {
	links: [
		{ from: "first", to: "second", value: 3 },
		{ from: "second", to: "first", value: 2 },
	],
	nodes: [
		{ key: "first", label: "A" },
		{ key: "second", label: "A" },
	],
};

/** A chain of things, each passing its value to the next. */
const chain = (values: readonly Value[]): ChordData<Value> => ({
	links: values.map((value, i) => ({
		from: `Row ${String(i + 1)}`,
		to: `Row ${String(i + 2)}`,
		value,
	})),
});

/** Every value of some links missing. */
const unvalued = (data: ChordData<Value>): ChordData<Value> => ({
	...data,
	links: data.links.map((link) => ({ ...link, value: Number.NaN })),
});

type Draw = (
	data: ChordData<Value>,
	env: Env,
	measure?: Measure,
	header?: Header,
) => ReturnType<typeof chordChart>;

/** A ring chart's cases, drawn by a function of its data. */
const ringKind = (draw: Draw, twins: number): Kind => ({
	headed: (h, e) => draw(PLANS, e, revenue, h),
	draw: (e) => draw(PLANS, e),
	missing: (e) => draw(unvalued(PLANS), e),
	empty: (e) => draw({ links: [] }, e),
	why: { empty: "No rows", missing: "Every value is missing" },
	// A stop for each piece and each ribbon: on a loom, a piece for each thing on each side.
	twins: { draw: (e) => draw(TWINS, e), apart: "stops", count: twins },
	from: (values, of, e) => draw(chain(values), e, of),
});

export const CHORD: Kind = ringKind(
	(data, e, of = revenue, h = HEADER) => chordChart(data, { ...h, measure: of }, e),
	4,
);

export const LOOM: Kind = ringKind(
	(data, e, of = revenue, h = HEADER) =>
		loomChart(data, { ...h, measure: of, fromLabel: "Last year", toLabel: "This year" }, e),
	6,
);

/** A progress ring of revenue against its goal, in a measure. */
const ring = (value: Value, goal: Value, e: Env, of: Measure = revenue) =>
	progressChart({ value, goal }, { measure: of }, e);

export const PROGRESS: Kind = {
	// A progress ring has no header: it draws and says the same under any.
	headed: (_h, e) => ring(360, 500, e),
	draw: (e) => ring(360, 500, e),
	missing: (e) => ring(Number.NaN, 500, e),
	empty: (e) => ring(null, null, e),
	from: (values, of, e) => ring(values.at(-1) ?? null, values[0] ?? null, e, of),
};
