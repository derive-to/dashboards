import * as fc from "fast-check";
import type { GridData, GridOptions, Named, Value } from "../src/index";
import {
	anySlots,
	envs,
	headers,
	keyed,
	measures,
	names,
	numbers,
	rowsOf,
	settled,
	values,
} from "./arbitraries";

// The grids every law of a grid is run over: any rows and columns (none, one, more rows than
// fit, labels that repeat, some known by a key), values missing or below zero, a range to shade
// by, a column of sizes, and any palette place. `data(false)` is the grid as given, and
// `data(true)` the same with every number that is not finite taken out.

const label: fc.Arbitrary<Named> = names.map((text) => ({ label: text }));

export const grids = fc
	.record(
		{
			rows: keyed(rowsOf(label)),
			columns: keyed(fc.array(label, { maxLength: 14 })),
			cells: fc.array(fc.array(values, { minLength: 14, maxLength: 14 }), {
				minLength: 120,
				maxLength: 120,
			}),
			sized: fc.boolean(),
			env: envs,
			header: headers,
			measure: measures,
			range: fc.tuple(numbers, numbers),
			rowTitle: names,
			slot: anySlots,
		},
		{ requiredKeys: ["rows", "columns", "cells", "sized", "env", "header", "measure", "slot"] },
	)
	.map(({ rows: given, columns, cells, sized, env, header, ...rest }) => {
		const data = (clean: boolean): GridData<Value> => ({
			rows: given,
			columns,
			values: given.map((_row, r) =>
				columns.map((_column, c) => {
					const value = cells[r]?.[c] ?? null;
					return clean ? settled(value) : value;
				}),
			),
		});
		const sizes = sized ? { sizes: given.map((_l, i) => String(i * 1000)), sizeTitle: "Size" } : {};
		const options: GridOptions = { ...header, ...rest, ...sizes };
		return { data, env, options };
	});
