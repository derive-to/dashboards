import { type IntervalRow, intervalChart, type Value } from "../src/index";
import { HEADER, type Kind, revenue, rowKind } from "./every-kind-cases";

// The interval chart on one small input, for the laws every kind keeps (`every-kind.ts`): three
// rows, one with no estimate; made from a list of values, each row is an estimate with an
// interval one either side of it. It is given no line to judge by here: the laws of every kind
// ask that values too close to write apart are coloured neither good nor bad, and the line's own
// laws are in `interval.laws.test.ts`.

export const INTERVAL: Kind = {
	...rowKind<IntervalRow<Value>>(
		(rows, e, of = revenue, h = HEADER) =>
			intervalChart(rows, { ...h, measure: of, intervalLabel: "95% interval" }, e),
		[
			{ label: "Pro", value: 30, low: 24, high: 36 },
			{ label: "Team", value: null, low: null, high: 14 },
			{ label: "Starter", value: 12, low: 8, high: 22 },
		],
		{
			blank: (row) => ({ ...row, value: Number.NaN }),
			make: (value, i) => ({
				label: `Row ${String(i + 1)}`,
				value,
				low: value === null ? null : value - 1,
				high: value === null ? null : value + 1,
			}),
		},
	),
	why: { empty: "No rows", missing: "Every value is missing" },
};
