import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type FlowData,
	flowChart,
	histogramChart,
	lineChart,
	measure,
	type PartRow,
	partsChart,
	renderSvg,
	type Scene,
	type StackData,
	type SwarmPoint,
	stackChart,
	swarmChart,
	type TimeTable,
	type TreemapRow,
	tableMeasure,
	timeBuckets,
	treemapChart,
	type ValueIn,
} from "../src/index";

/**
 * A list changed in place (a value set, a name or a group changed, a row pushed or taken off)
 * is drawn as it now is, never as it was: drawn again, a chart of it draws what a fresh copy of
 * it draws, in every kind that keeps what it read of a list or a table across a resize (the
 * five kinds of parts, stacks, treemaps, flows and swarms, the time kinds, the histogram). A host
 * that keeps its rows in a store it updates in place sees its new numbers.
 */

const visits = measure("Visits");
const env = { width: 520, height: 300, measure: tableMeasure };

/** A value as a host sends it: a number, decimal text, or none. */
const value: fc.Arbitrary<ValueIn> = fc.oneof(
	fc.integer({ min: 0, max: 900 }),
	fc.integer({ min: 0, max: 90_000 }).map((cents) => (cents / 100).toFixed(2)),
	fc.constant(null),
);

/** A change made in place: which entry, what to, and how. */
const changes = fc.record({
	at: fc.nat(),
	value,
	label: fc.constantFrom("Renamed", "Plan B", "Zed"),
	how: fc.constantFrom("value", "label", "push", "pop"),
});
type Change = typeof changes extends fc.Arbitrary<infer T> ? T : never;

/** Named things with a value each, keyed apart. */
const named = fc.array(
	fc.record({ label: fc.constantFrom("Pro", "Team", "Free", "Basic"), value }),
	{
		minLength: 1,
		maxLength: 10,
	},
);

/** Rows of a whole, each keyed by its place. */
const rowsOf = (list: readonly { label: string; value: ValueIn }[]): PartRow[] =>
	list.map((one, i) => ({ key: `k${String(i)}`, ...one }));

/** A list of named values, changed in place as the change says. */
function changed<T extends { key?: string; label: string; value: ValueIn }>(
	list: T[],
	change: Change,
	more: (key: string) => T,
): T[] {
	const one = list[change.at % list.length];
	if (change.how === "push") list.push(more(`new${String(list.length)}`));
	else if (change.how === "pop") list.pop();
	else if (one !== undefined && change.how === "label") one.label = change.label;
	else if (one !== undefined) one.value = change.value;
	return list;
}

/** A stack, changed in place: a value of a row, a row's name, a row pushed or taken off. */
function stackChanged(
	stack: StackData & { values: ValueIn[][]; rows: { key: string; label: string }[] },
	change: Change,
): typeof stack {
	const row = change.at % stack.rows.length;
	const values = stack.values[row];
	if (change.how === "push") {
		stack.rows.push({ key: `new${String(stack.rows.length)}`, label: change.label });
		stack.values.push(stack.parts.map(() => change.value));
	} else if (change.how === "pop") {
		stack.rows.pop();
		stack.values.pop();
	} else if (change.how === "label") {
		const one = stack.rows[row];
		if (one !== undefined) one.label = change.label;
	} else if (values !== undefined) values[change.at % values.length] = change.value;
	return stack;
}

/** A flow changed in place: a link's value, a link pushed or taken off. */
function flowChanged(
	flow: { links: { from: string; to: string; value: ValueIn }[] },
	change: Change,
): typeof flow {
	const link = flow.links[change.at % flow.links.length];
	if (change.how === "push")
		flow.links.push({ from: "start", to: `new${String(flow.links.length)}`, value: change.value });
	else if (change.how === "pop") flow.links.pop();
	else if (link !== undefined) link.value = change.value;
	return flow;
}

/** A list of values changed in place: one set, one pushed, or the last taken off. */
function valuesChanged(values: ValueIn[], change: Change): ValueIn[] {
	if (change.how === "push") values.push(change.value);
	else if (change.how === "pop") values.pop();
	else values[change.at % values.length] = change.value;
	return values;
}

/** What a scene shows and says. */
const seen = (scene: Scene) => [scene.summary, renderSvg(scene)];

/**
 * A chart of some data drawn, then drawn again after the data is changed in place, and a fresh
 * copy of it drawn (a deep copy, unless the data holds what no copy can, a measure's functions).
 */
function redrawn<T>(
	data: T,
	change: (data: T) => unknown,
	draw: (data: T) => Scene,
	copy: (data: T) => T = structuredClone,
) {
	draw(data);
	change(data);
	return { again: seen(draw(data)), fresh: seen(draw(copy(data))) };
}

const stacks = fc
	.record({
		rows: fc.integer({ min: 1, max: 6 }),
		parts: fc.integer({ min: 1, max: 4 }),
		values: fc.array(value, { minLength: 24, maxLength: 24 }),
	})
	.map(({ rows, parts, values }) => ({
		rows: Array.from({ length: rows }, (_r, r) => ({
			key: `r${String(r)}`,
			label: `Row ${String(r)}`,
		})),
		parts: Array.from({ length: parts }, (_p, p) => ({
			key: `p${String(p)}`,
			label: `Part ${String(p)}`,
		})),
		values: Array.from({ length: rows }, (_r, r) =>
			Array.from({ length: parts }, (_p, p) => values[r * parts + p] ?? null),
		),
	}));

const flows = fc.array(value, { minLength: 1, maxLength: 8 }).map((values) => ({
	links: values.map((one, i) => ({
		from: i % 2 === 0 ? "start" : "middle",
		to: `end${String(i)}`,
		value: one,
	})),
}));

const swarms = fc.array(
	fc.record({
		label: fc.constantFrom("Ash", "Birch", "Cedar"),
		value,
		group: fc.constantFrom("Pro", "Team"),
	}),
	{ minLength: 1, maxLength: 30 },
);

/** A week of days, one series of a value a day, and that series' values, to change in place. */
const days = fc.array(value, { minLength: 7, maxLength: 7 }).map((values) => ({
	values,
	table: {
		x: timeBuckets("2026-11-02", { grain: "day", count: 7 }),
		series: [{ key: "visits", label: "Visits", measure: visits, values }],
	} satisfies TimeTable<ValueIn>,
}));

/** A fresh copy of a table: its buckets and each series' values copied, its measures the same. */
const tableCopy = (table: TimeTable<ValueIn>): TimeTable<ValueIn> => ({
	x: { ...table.x, buckets: table.x.buckets.map((bucket) => ({ ...bucket })) },
	series: table.series.map((one) => ({ ...one, values: [...one.values] })),
});

describe("a list changed in place", () => {
	it("is drawn as it now is by a line chart", () => {
		fc.assert(
			fc.property(days, changes, ({ table, values }, change) => {
				const { again, fresh } = redrawn(
					table,
					() => valuesChanged(values, { ...change, how: "value" }),
					(data) => lineChart(data, {}, env),
					tableCopy,
				);
				expect(again).toEqual(fresh);
			}),
		);
	});

	it("is drawn as it now is by a histogram", () => {
		fc.assert(
			fc.property(fc.array(value, { minLength: 1, maxLength: 40 }), changes, (list, change) => {
				const { again, fresh } = redrawn(
					list,
					(values) => valuesChanged(values, change),
					(values) => histogramChart(values, { measure: visits }, env),
				);
				expect(again).toEqual(fresh);
			}),
		);
	});

	it("is drawn as it now is by a parts chart", () => {
		fc.assert(
			fc.property(named, changes, (list, change) => {
				const { again, fresh } = redrawn(
					rowsOf(list),
					(rows) =>
						changed(rows, change, (key) => ({ key, label: change.label, value: change.value })),
					(rows) => partsChart(rows, { measure: visits }, env),
				);
				expect(again).toEqual(fresh);
			}),
		);
	});

	it("is drawn as it now is by a treemap", () => {
		fc.assert(
			fc.property(named, changes, (list, change) => {
				const { again, fresh } = redrawn(
					rowsOf(list) satisfies TreemapRow[],
					(rows) =>
						changed(rows, change, (key) => ({ key, label: change.label, value: change.value })),
					(rows) => treemapChart(rows, { measure: visits }, env),
				);
				expect(again).toEqual(fresh);
			}),
		);
	});

	it("is drawn as it now is by a stack", () => {
		fc.assert(
			fc.property(stacks, changes, (stack, change) => {
				const { again, fresh } = redrawn(
					stack,
					(data) => stackChanged(data, change),
					(data) => stackChart(data, { measure: visits }, env),
				);
				expect(again).toEqual(fresh);
			}),
		);
	});

	it("is drawn as it now is by a flow", () => {
		fc.assert(
			fc.property(flows, changes, (flow, change) => {
				const { again, fresh } = redrawn(
					flow,
					(data) => flowChanged(data, change),
					(data: FlowData) => flowChart(data, { measure: visits }, env),
				);
				expect(again).toEqual(fresh);
			}),
		);
	});

	it("is drawn as it now is by a swarm", () => {
		fc.assert(
			fc.property(swarms, changes, (list, change) => {
				const { again, fresh } = redrawn(
					list.map((one, i): SwarmPoint & { key: string } => ({
						key: `a${String(i)}`,
						...one,
					})),
					(points) =>
						changed(points, change, (key) => ({
							key,
							label: change.label,
							value: change.value,
							group: "Pro",
						})),
					(points) => swarmChart(points, { measure: visits }, env),
				);
				expect(again).toEqual(fresh);
			}),
		);
	});
});
