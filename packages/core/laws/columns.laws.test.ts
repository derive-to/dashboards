import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type ColumnSettings,
	columnBeside,
	columnMovedTo,
	columnSet,
	type Placeable,
	placedColumns,
} from "../src/index";

// How a table's columns stand, whatever is set for them and whatever its rows have.

const id = fc.constantFrom("a", "b", "c", "d", "e", "gone");
const columns: fc.Arbitrary<Placeable[]> = fc.uniqueArray(
	fc.record({
		id: fc.constantFrom("a", "b", "c", "d", "e"),
		part: fc.constantFrom("group" as const, "measure" as const),
	}),
	{ selector: (column) => column.id, minLength: 1 },
);
const settings: fc.Arbitrary<ColumnSettings> = fc.record({
	columnOrder: fc.uniqueArray(id),
	columnSettings: fc.dictionary(id, fc.record({ hidden: fc.boolean() })),
});
const idsOf = (of: readonly Placeable[], set: ColumnSettings) =>
	placedColumns(of, set).map(({ column }) => column.id);

describe("a table's columns", () => {
	it("are every column once, the groups before the measures", () => {
		fc.assert(
			fc.property(columns, settings, (of, set) => {
				const placed = placedColumns(of, set).map(({ column }) => column);
				expect(placed.map((c) => c.id).toSorted()).toEqual(of.map((c) => c.id).toSorted());
				const parts = placed.map((c) => c.part ?? "");
				expect(parts).toEqual(parts.toSorted((a, b) => a.localeCompare(b)));
			}),
		);
	});

	it("moved one step pass the one beside them, and no other", () => {
		fc.assert(
			fc.property(
				columns,
				settings,
				fc.nat(),
				fc.constantFrom(-1 as const, 1 as const),
				(of, set, n, by) => {
					const moving = of[n % of.length]?.id ?? "";
					const to = columnBeside(of, set, { id: moving, by });
					fc.pre(to !== undefined);
					const there = columnMovedTo(of, set, { id: moving, to });
					fc.pre(there !== undefined);
					const shown = (order: readonly string[]) =>
						order.filter((c) => set.columnSettings?.[c]?.hidden !== true);
					expect(shown(there).indexOf(moving)).toBe(shown(idsOf(of, set)).indexOf(moving) + by);
					const moved = { ...set, columnOrder: there };
					expect(columnBeside(of, moved, { id: moving, by: by === 1 ? -1 : 1 })).toBe(to);
				},
			),
		);
	});

	it("keep what is set for the others when one is changed, and nothing when all of it is unset", () => {
		fc.assert(
			fc.property(settings, id, fc.integer({ min: 40, max: 1200 }), (set, one, width) => {
				const wide = columnSet(set, one, { width });
				const plain = columnSet({ columnSettings: wide }, one, {
					width: undefined,
					hidden: undefined,
				});
				expect(wide[one]?.width).toBe(width);
				const { [one]: _was, ...others } = set.columnSettings ?? {};
				expect(plain).toEqual(others);
			}),
		);
	});
});
