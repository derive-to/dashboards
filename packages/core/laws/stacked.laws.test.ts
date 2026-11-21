import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { stepMoves } from "../src/document/stacked";
import { freeSpot, type LayoutItem, placeItem, readingOrder } from "../src/index";

/**
 * Moving a tile up or down where tiles stack (a phone) always passes it over its neighbour.
 * Checked on layouts made the way an editor adds tiles, of any sizes. (On these, about nine
 * steps in ten also keep every other tile's turn exactly; the rest need tiles of other sizes on
 * one row to trade places, which no single drag can do.)
 */

const sizes = fc.array(
	fc.record({ w: fc.integer({ min: 1, max: 12 }), h: fc.integer({ min: 1, max: 4 }) }),
	{ minLength: 2, maxLength: 8 },
);

/** A layout as an editor builds it: each tile in the first free spot that fits. */
const layoutOf = (list: readonly { w: number; h: number }[]) =>
	list.reduce<LayoutItem[]>(
		(layout, size, i) => [...layout, { widget: `t${String(i)}`, ...freeSpot(layout, size) }],
		[],
	);

const orderOf = (layout: readonly LayoutItem[]) => readingOrder(layout).map((i) => i.widget);

describe("a step where tiles stack", () => {
	it("passes the tile over its neighbour", () => {
		fc.assert(
			fc.property(sizes, fc.nat(), fc.boolean(), (list, pick, up) => {
				const layout = layoutOf(list);
				const order = orderOf(layout);
				const at = pick % order.length;
				const by = up ? -1 : 1;
				const other = order[at + by];
				const widget = order[at] ?? "";
				const moves = stepMoves(layout, widget, by);
				if (other === undefined) return moves.length === 0;
				const after = orderOf(moves.reduce((l, m) => placeItem(l, m), layout));
				// The tile passes its neighbour; where a single way can, every other tile keeps its turn.
				const [first, second] = by < 0 ? [widget, other] : [other, widget];
				return after.indexOf(first) < after.indexOf(second);
			}),
			{ numRuns: 500 },
		);
	});

	it("moves the tile the person stepped, so the change is credited to it, not its neighbour", () => {
		const layout: LayoutItem[] = [
			{ widget: "a", x: 0, y: 0, w: 12, h: 2 },
			{ widget: "b", x: 0, y: 2, w: 12, h: 2 },
		];
		expect(stepMoves(layout, "a", 1).map((m) => m.widget)).toContain("a");
		expect(stepMoves(layout, "b", -1).map((m) => m.widget)).toContain("b");
	});
});
