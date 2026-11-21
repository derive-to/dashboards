import * as fc from "fast-check";
import { type BarOptions, type BarRow, keyOf, type Value } from "../src/index";
import {
	anySlots,
	colors,
	envs,
	headers,
	keyed,
	measures,
	names,
	rowsOf,
	settled,
	values,
} from "./arbitraries";

// The ranked bars every law of ranked bars draws: any rows (none, one, more than fit, values
// missing or below zero, a host's own words for a value, a tick to read a bar against, Other,
// rows known by a key, rows that bring a colour or a palette place), in any room, under any
// header, with some rows in focus and any palette place for the chart.

/** Rows as a host sends them. */
const rows: fc.Arbitrary<BarRow<Value>[]> = keyed(
	rowsOf(
		fc.record(
			{
				label: names,
				value: values,
				text: names,
				against: values.filter((v) => v !== null),
				other: fc.boolean(),
				color: colors.filter((color) => color !== undefined),
				slot: anySlots,
			},
			{ requiredKeys: ["label", "value"] },
		),
	),
);

/** A row with every number that is not finite taken as missing. */
export const settledRow = ({ against, ...row }: BarRow<Value>): BarRow<Value> => ({
	...row,
	value: settled(row.value),
	...(against === undefined || settled(against) === null ? {} : { against }),
});

/** Ranked bars: the rows, the room, the rows in focus, and the options. */
export const bars = fc
	.record(
		{
			rows,
			env: envs,
			header: headers,
			measure: measures,
			sort: fc.constantFrom("value" as const, "given" as const),
			focused: fc.integer({ min: 0, max: 2 }),
			againstLabel: names,
			slot: anySlots,
		},
		{ requiredKeys: ["rows", "env", "header", "measure", "sort", "focused", "slot"] },
	)
	.map(({ rows: given, env, header, focused, ...rest }) => {
		const focus = given.slice(0, focused).map((row) => keyOf(row));
		const options: BarOptions = { ...header, ...rest, ...(focused > 0 ? { focus } : {}) };
		return { rows: given, env, focus, options };
	});

/**
 * The rows each with a key of its own, and the options with the same rows in focus: so each bar
 * is paired with one row.
 */
export function rekeyed(given: readonly BarRow<Value>[], options: BarOptions) {
	const pairs = given.map((row, i) => ({ row, own: { ...row, key: `#${String(i)}` } }));
	const { focus, ...rest } = options;
	const kept = pairs.filter(({ row }) => focus?.includes(keyOf(row)) === true);
	return {
		rows: pairs.map(({ own }) => own),
		options: { ...rest, ...(focus === undefined ? {} : { focus: kept.map(({ own }) => own.key) }) },
	};
}

/**
 * The rows with no two slots alike: a row whose slot is one an earlier row has (a slot that is
 * not a number standing as 0) asks for none. Which of two rows of one slot keeps its
 * place goes by the order the chart ranks them in, which a law of colours does not know; two
 * slots a palette apart still meet.
 */
export function apartSlots(given: readonly BarRow<Value>[]): BarRow<Value>[] {
	const seen = new Set<number>();
	return given.map(({ slot, ...row }) => {
		const read = slot !== undefined && Number.isNaN(slot) ? 0 : slot;
		const fresh = read !== undefined && !seen.has(read);
		if (read !== undefined) seen.add(read);
		return fresh ? { ...row, slot: slot ?? 0 } : row;
	});
}
