import {
	type Env,
	type FlowData,
	flowChart,
	type PartRow,
	partsChart,
	type StackData,
	type StackRow,
	stackChart,
	type TreemapRow,
	treemapChart,
	type Value,
	type ValueIn,
} from "../src/index";
import { HEADER, type Kind, revenue, rowKind } from "./every-kind-cases";

// The charts of a whole, the stack and the flow, each on one small input, for the laws every
// kind keeps (`every-kind.ts` holds the rest): a treemap and a parts bar drawn from rows, one
// with no value; bars by plan split into two parts, one value missing; and a flow from a start
// to outcomes good and bad, one path with no value. And the same things a parts chart is drawn
// from, as a stack of one row and as a flow from one start, for the laws that hold them alike.

/** The row a stack of one row is, unless told. */
const ROW: StackRow = { key: "row", label: "Row" };

/** A stack of one row, a part for each thing given, its value the thing's. */
export const oneRow = (
	things: readonly { key: string; label: string; value: ValueIn }[],
	row = ROW,
): StackData => ({
	rows: [row],
	parts: things.map(({ key, label }) => ({ key, label })),
	values: [things.map((thing) => thing.value)],
});

/** A flow from one start to an end for each thing given, by its key, of the thing's value. */
export const fromOneStart = (
	things: readonly { key: string; value: ValueIn }[],
	start = "start",
): FlowData => ({
	links: things.map((thing) => ({ from: start, to: thing.key, value: thing.value })),
});

const name = (i: number) => `Row ${String(i + 1)}`;

/** Revenue by plan split into new and expansion, one value missing. */
const STACK: StackData<Value> = {
	rows: [{ label: "Pro" }, { label: "Team" }, { label: "Starter" }],
	parts: [{ label: "New" }, { label: "Expansion" }],
	values: [
		[30, 12],
		[20, null],
		[8, 4],
	],
};

/** A stack under a header, in a measure. */
const stack = (data: StackData<Value>, e: Env, of = revenue, h = HEADER) =>
	stackChart(data, { ...h, measure: of }, e);

/** A stack of one part: a row a value. */
const single = (values: readonly Value[]): StackData<Value> => ({
	rows: values.map((_v, i) => ({ label: name(i) })),
	parts: [{ label: "Revenue" }],
	values: values.map((value) => [value]),
});

/** A flow from one start to an end for each value: one link a value. */
const fanned = (values: readonly Value[]): FlowData<Value> => ({
	links: values.map((value, i) => ({ from: "Start", to: name(i), value })),
});

/** A flow of revenue: visits that convert or leave, and the converted that stay or go. */
const FLOW: FlowData<Value> = {
	links: [
		{ from: "Trial", to: "Paid", value: 300 },
		{ from: "Trial", to: "Left", value: 700 },
		{ from: "Paid", to: "Kept", value: 240 },
		{ from: "Paid", to: "Lost", value: null },
	],
	nodes: [
		{ key: "Kept", label: "Kept", tone: "good" },
		{ key: "Left", label: "Left", tone: "bad" },
	],
};

/** A flow under a header, in a measure. */
const flow = (data: FlowData<Value>, e: Env, of = revenue, h = HEADER) =>
	flowChart(data, { ...h, measure: of }, e);

/** The charts of a whole and the flow, by name. */
export const WHOLES: Readonly<Record<string, Kind>> = {
	treemap: {
		...rowKind<TreemapRow<Value>>(
			(rows, e, of = revenue, h = HEADER) => treemapChart(rows, { ...h, measure: of }, e),
			[
				{ label: "Pro", value: 30 },
				{ label: "Team", value: null },
				{ label: "Starter", value: 12 },
			],
			{
				blank: (row) => ({ ...row, value: Number.NaN }),
				make: (value, i) => ({ label: name(i), value }),
			},
		),
		// With no part above zero, a treemap names each in a row and why, as a parts chart does,
		// in the order it lays parts: by value, ties by key.
		missingNamed: ["Pro", "Starter", "Team"],
		why: { empty: "No rows" },
	},
	parts: {
		...rowKind<PartRow<Value>>(
			(rows, e, of = revenue, h = HEADER) => partsChart(rows, { ...h, measure: of }, e),
			[
				{ label: "Pro", value: 30 },
				{ label: "Team", value: null },
				{ label: "Starter", value: 12 },
			],
			{
				blank: (row) => ({ ...row, value: Number.NaN }),
				make: (value, i) => ({ label: name(i), value }),
			},
		),
		// With room, a parts chart names in a row each part with no value, and why.
		missingNamed: ["Pro", "Team", "Starter"],
		why: { empty: "No rows" },
	},
	flow: {
		headed: (h, e) => flow(FLOW, e, revenue, h),
		draw: (e) => flow(FLOW, e),
		missing: (e) => flow({ links: FLOW.links.map((link) => ({ ...link, value: Number.NaN })) }, e),
		empty: (e) => flow({ links: [] }, e),
		why: { empty: "No rows", missing: "Every value is missing" },
		// Two ends of one label and different keys: a stop for each, besides the start's and the
		// two ribbons'.
		twins: {
			draw: (e) =>
				flow(
					{
						links: [
							{ from: "start", to: "first", value: 3 },
							{ from: "start", to: "second", value: 2 },
						],
						nodes: [
							{ key: "first", label: "A" },
							{ key: "second", label: "A" },
						],
					},
					e,
				),
			apart: "stops",
			count: 5,
		},
		from: (values, of, e) => flow(fanned(values), e, of),
	},
	stack: {
		headed: (h, e) => stack(STACK, e, revenue, h),
		draw: (e) => stack(STACK, e),
		missing: (e) =>
			stack({ ...STACK, values: STACK.values.map((row) => row.map(() => Number.NaN)) }, e),
		empty: (e) => stack({ rows: [], parts: STACK.parts, values: [] }, e),
		why: { empty: "No rows", missing: "Every value is missing" },
		// Two rows of one label and different keys: a stop for each.
		twins: {
			draw: (e) =>
				stack(
					{
						rows: [
							{ label: "A", key: "first" },
							{ label: "A", key: "second" },
						],
						parts: STACK.parts,
						values: [
							[3, 1],
							[2, 2],
						],
					},
					e,
				),
			apart: "stops",
			count: 2,
		},
		from: (values, of, e) => stack(single(values), e, of),
	},
};
