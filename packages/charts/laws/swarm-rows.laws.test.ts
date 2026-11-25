import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Placed, placeOrder, rowsOf } from "../src/kinds/swarm-data";

/**
 * A swarm's rows are its groups: each row holds exactly the points of its group, in placing
 * order; the rows run by median, highest first, ties by name; the points in no group are last,
 * in a row of their own under the words for no group; with no group at all, one row holds every
 * point. Put in rows in one pass however many groups there are.
 */

const UNGROUPED = "No plan";

/** A point placed, in one of a few groups or none. */
const placed = fc
	.record({
		value: fc.integer({ min: -5, max: 40 }),
		group: fc.option(fc.constantFrom("Pro", "Starter", "Team", "Basic", "Free"), {
			nil: undefined,
		}),
	})
	.map(
		({ value, group }): Placed => ({
			key: `p${String(value)}${group ?? ""}`,
			label: `P${String(value)}`,
			value,
			group,
			size: undefined,
			below: undefined,
			digits: { value: undefined, size: undefined },
		}),
	);

/** Points placed, with keys told apart, in placing order as a swarm gives them. */
const placedAll = fc
	.array(placed, { maxLength: 60 })
	.map((list) => list.map((p, i) => ({ ...p, key: `${p.key}-${String(i)}` })).toSorted(placeOrder));

/** The middle of some values in order. */
function middle(values: readonly number[]): number {
	const half = Math.floor(values.length / 2);
	const high = values[half] ?? 0;
	return values.length % 2 === 1 ? high : ((values[half - 1] ?? 0) + high) / 2;
}

/** The rows by the rule, from its parts: each group's points, then the order of the rows. */
function rowsByRule(all: readonly Placed[]) {
	const names = [...new Set(all.flatMap((p) => p.group ?? []))];
	if (names.length === 0) return all.length === 0 ? [] : [{ label: "", points: all }];
	const rows = names
		.map((name) => ({ label: name, points: all.filter((p) => p.group === name) }))
		.toSorted(
			(a, b) =>
				middle(b.points.map((p) => p.value)) - middle(a.points.map((p) => p.value)) ||
				(a.label < b.label ? -1 : a.label > b.label ? 1 : 0),
		);
	const loose = all.filter((p) => p.group === undefined);
	return loose.length === 0 ? rows : [...rows, { label: UNGROUPED, points: loose }];
}

describe("a swarm's rows", () => {
	it("are its groups, each with exactly its points in placing order, by median then name, the points in no group last", () => {
		fc.assert(
			fc.property(placedAll, (all) => {
				const rows = rowsOf(all, UNGROUPED).map((row) => ({
					label: row.label,
					points: row.points,
				}));
				expect(rows).toEqual(rowsByRule(all));
			}),
		);
	});
});
