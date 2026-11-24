import {
	type Env,
	type FlowData,
	flowChart,
	type PartRow,
	partsChart,
	type TreemapRow,
	treemapChart,
	type Value,
} from "../src/index";
import { HEADER, type Kind, revenue, rowKind } from "./every-kind-cases";

// The charts of a whole and the flow, each on one small input, for the laws every kind keeps
// (`every-kind.ts` holds the rest): a treemap and a parts bar drawn from rows, one with no
// value, and a flow from a start to outcomes good and bad, one path with no value.

const name = (i: number) => `Row ${String(i + 1)}`;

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
	treemap: rowKind<TreemapRow<Value>>(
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
	parts: rowKind<PartRow<Value>>(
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
	flow: {
		headed: (h, e) => flow(FLOW, e, revenue, h),
		draw: (e) => flow(FLOW, e),
		missing: (e) => flow({ links: FLOW.links.map((link) => ({ ...link, value: Number.NaN })) }, e),
		empty: (e) => flow({ links: [] }, e),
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
};
