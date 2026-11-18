import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { placeLabels, type WantedLabel } from "../src/layout/place-labels";
import { anchored, asBounds, overlap, reaches } from "./scene";

/**
 * Names beside dots are placed by `placeLabels`. A reader trusts that a name sits by its own dot
 * and hides nothing, so the laws are: no two names overlap, no name covers any dot, every name
 * is inside the plot, the same dots always get the same names, and a lone name with room is
 * always placed.
 */
const BOUNDS = { x: 0, y: 0, width: 400, height: 300 };
/** A box already taken, which no name may touch. */
const TAKEN = { x: 100, y: 100, width: 120, height: 40 };

const label = fc.record({
	x: fc.integer({ min: -20, max: 420 }),
	y: fc.integer({ min: -20, max: 320 }),
	r: fc.integer({ min: 1, max: 18 }),
	width: fc.integer({ min: 4, max: 140 }),
	height: fc.integer({ min: 6, max: 18 }),
});
const labels = fc.array(label, { maxLength: 40 });
const dots = fc.array(
	fc.record({
		x: fc.integer({ min: 0, max: 400 }),
		y: fc.integer({ min: 0, max: 300 }),
		r: fc.integer({ min: 1, max: 18 }),
	}),
	{ maxLength: 30 },
);

/**
 * Each placed name's box: the size it wanted, set where it was placed by the rule every text is
 * set by (across by its anchor, down from its middle).
 */
const boxes = (wanted: readonly WantedLabel[], extra: Parameters<typeof placeLabels>[2] = {}) =>
	placeLabels(wanted, BOUNDS, extra).flatMap((spot, i) => {
		const want = wanted[i];
		return spot === undefined || want === undefined
			? []
			: [anchored({ ...spot, baseline: "middle" }, want)];
	});

/** Whether some spot of the eight has room for a name: right or left of its dot, and above or below it. */
function hasRoom(wanted: WantedLabel): boolean {
	const across = Math.max(wanted.x, BOUNDS.width - wanted.x) - wanted.r - 3;
	return across >= wanted.width && wanted.y >= 9 && wanted.y <= BOUNDS.height - 9;
}

describe("names placed beside dots", () => {
	it("never overlap one another", () => {
		fc.assert(
			fc.property(labels, (wanted) => {
				const placed = boxes(wanted);
				for (const [i, a] of placed.entries())
					for (const b of placed.slice(i + 1)) expect(overlap(a, b, 0)).toBe(false);
			}),
		);
	});

	it("never cover any dot, theirs or another's", () => {
		fc.assert(
			fc.property(labels, dots, (wanted, points) => {
				for (const box of boxes(wanted, { dots: points }))
					for (const dot of [...wanted, ...points]) expect(reaches(box, dot)).toBe(false);
			}),
		);
	});

	it("keep clear of boxes already taken", () => {
		fc.assert(
			fc.property(labels, (wanted) => {
				for (const box of boxes(wanted, { taken: [TAKEN] }))
					expect(overlap(box, asBounds(TAKEN), 0)).toBe(false);
			}),
		);
	});

	it("are all inside the bounds", () => {
		fc.assert(
			fc.property(labels, (wanted) => {
				for (const box of boxes(wanted)) {
					expect(box.left).toBeGreaterThanOrEqual(BOUNDS.x);
					expect(box.top).toBeGreaterThanOrEqual(BOUNDS.y);
					expect(box.right).toBeLessThanOrEqual(BOUNDS.x + BOUNDS.width);
					expect(box.bottom).toBeLessThanOrEqual(BOUNDS.y + BOUNDS.height);
				}
			}),
		);
	});

	it("land the same way every time", () => {
		fc.assert(
			fc.property(labels, dots, (wanted, points) => {
				expect(placeLabels(wanted, BOUNDS, { dots: points })).toEqual(
					placeLabels(wanted, BOUNDS, { dots: points }),
				);
			}),
		);
	});

	it("place a lone name whose dot has room beside it", () => {
		const lone = fc
			.record({
				r: fc.integer({ min: 1, max: 18 }),
				width: fc.integer({ min: 4, max: 140 }),
				height: fc.integer({ min: 6, max: 18 }),
			})
			.chain((size) =>
				fc.record({
					x: fc.integer({ min: size.r, max: BOUNDS.width - size.r }),
					y: fc.integer({ min: size.r, max: BOUNDS.height - size.r }),
					r: fc.constant(size.r),
					width: fc.constant(size.width),
					height: fc.constant(size.height),
				}),
			);
		fc.assert(
			fc.property(lone, (wanted) => {
				fc.pre(hasRoom(wanted));
				expect(placeLabels([wanted], BOUNDS)[0]).toBeDefined();
			}),
		);
	});
});
