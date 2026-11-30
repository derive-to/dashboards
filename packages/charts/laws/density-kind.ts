import { densityChart, type SwarmPoint, type Value } from "../src/index";
import { HEADER, type Kind, revenue } from "./every-kind-cases";

// The density chart on one small input, for the laws every kind keeps (`every-kind.ts`): two
// groups of forty and thirty-two deals, enough for a curve each, one deal with no value. Made
// from a list of values, each value is a point in no group. It leaves `twins` out: its stops are
// bands, never a thing given, so no label is shared between two of them.

/** Points of a group: `counts[i]` of them at the value `(i + 1) * 10`. */
const group = (name: string, counts: readonly number[]): SwarmPoint<Value>[] =>
	counts.flatMap((count, at) =>
		Array.from({ length: count }, (_v, i) => ({
			label: `${name} ${String(i)}`,
			value: (at + 1) * 10,
			group: name,
		})),
	);

/** Forty deals won, thirty-two lost and one lost with no value. */
const DEALS: SwarmPoint<Value>[] = [
	...group("Won", [4, 8, 16, 8, 4]),
	...group("Lost", [12, 9, 6, 4, 1]),
	{ label: "Lost open", value: null, group: "Lost" },
];

export const DENSITY: Kind = {
	headed: (h, e) => densityChart(DEALS, { ...h, measure: revenue }, e),
	draw: (e) => densityChart(DEALS, { ...HEADER, measure: revenue }, e),
	missing: (e) =>
		densityChart(
			DEALS.map((point) => ({ ...point, value: Number.NaN })),
			{ ...HEADER, measure: revenue },
			e,
		),
	empty: (e) => densityChart([], { ...HEADER, measure: revenue }, e),
	from: (values, of, e) =>
		densityChart(
			values.map((value, i) => ({ label: `Point ${String(i + 1)}`, value })),
			{ ...HEADER, measure: of },
			e,
		),
	why: { empty: "No rows", missing: "Every value is missing" },
};
