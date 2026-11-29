import { type DumbbellRow, slopeChart, type Value } from "../src/index";
import { HEADER, type Kind, revenue, rowKind } from "./every-kind-cases";

// The slope chart on one small input, for the laws every kind keeps (`every-kind.ts`): three
// rows, one with no value then, so two have an order to compare. Made from a list of values,
// each row holds its value then and now, so the order now is the order then and no row moved.

export const SLOPE: Kind = {
	...rowKind<DumbbellRow<Value>>(
		(rows, e, of = revenue, h = HEADER) =>
			slopeChart(rows, { ...h, measure: of, fromLabel: "Last year", toLabel: "This year" }, e),
		[
			{ label: "Pro", from: 20, to: 30 },
			{ label: "Team", from: null, to: 12 },
			{ label: "Starter", from: 15, to: 10 },
		],
		{
			blank: (row) => ({ ...row, from: null, to: Number.NaN }),
			make: (value, i) => ({ label: `Row ${String(i + 1)}`, from: value, to: value }),
		},
	),
	why: { empty: "No rows", missing: "Every value is missing" },
};
