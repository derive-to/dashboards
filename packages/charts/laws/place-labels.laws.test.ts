import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	covers,
	labelBox,
	overlaps,
	placeLabels,
	type WantedLabel,
} from "../src/layout/place-labels";

/**
 * Names beside dots are placed by `placeLabels`. A reader trusts that a name sits by its own dot
 * and hides nothing, so the laws are: no two names overlap, no name covers any dot, every name
 * is inside the plot, the same dots always get the same names, and a lone name with room is
 * always placed.
 */
const BOUNDS = { x: 0, y: 0, width: 400, height: 300 };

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

/** Each placed name's box, with the name it belongs to. */
const boxes = (wanted: readonly WantedLabel[], extra: Parameters<typeof placeLabels>[2] = {}) =>
	placeLabels(wanted, BOUNDS, extra).flatMap((spot, i) => {
		const want = wanted[i];
		return spot === undefined || want === undefined ? [] : [labelBox(spot, want)];
	});

describe("names placed beside dots", () => {
	it("never overlap one another", () => {
		fc.assert(
			fc.property(labels, (wanted) => {
				const placed = boxes(wanted);
				for (const [i, a] of placed.entries())
					for (const b of placed.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
			}),
		);
	});

	it("never cover any dot, theirs or another's", () => {
		fc.assert(
			fc.property(labels, dots, (wanted, points) => {
				for (const box of boxes(wanted, { points }))
					for (const dot of [...wanted, ...points]) expect(covers(box, dot)).toBe(false);
			}),
		);
	});

	it("keep clear of boxes already taken", () => {
		fc.assert(
			fc.property(labels, (wanted) => {
				const taken = [{ x: 100, y: 100, width: 120, height: 40 }];
				for (const box of boxes(wanted, { taken }))
					expect(overlaps(box, taken[0] ?? box)).toBe(false);
			}),
		);
	});

	it("are all inside the bounds", () => {
		fc.assert(
			fc.property(labels, (wanted) => {
				for (const box of boxes(wanted)) {
					expect(box.x).toBeGreaterThanOrEqual(BOUNDS.x);
					expect(box.y).toBeGreaterThanOrEqual(BOUNDS.y);
					expect(box.x + box.width).toBeLessThanOrEqual(BOUNDS.x + BOUNDS.width);
					expect(box.y + box.height).toBeLessThanOrEqual(BOUNDS.y + BOUNDS.height);
				}
			}),
		);
	});

	it("land the same way every time", () => {
		fc.assert(
			fc.property(labels, dots, (wanted, points) => {
				expect(placeLabels(wanted, BOUNDS, { points })).toEqual(
					placeLabels(wanted, BOUNDS, { points }),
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
				// Some spot of the eight has room: right or left of it, and above or below it.
				const across = Math.max(wanted.x, BOUNDS.width - wanted.x) - wanted.r - 3;
				fc.pre(across >= wanted.width && wanted.y >= 9 && wanted.y <= BOUNDS.height - 9);
				expect(placeLabels([wanted], BOUNDS)[0]).toBeDefined();
			}),
		);
	});
});
