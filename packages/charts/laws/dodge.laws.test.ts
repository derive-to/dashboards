import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { dodge, roomFor, type Wanted } from "../src/layout/dodge";

/**
 * Labels at the ends of lines are moved apart by `dodge`. A reader trusts that a label sits
 * beside its own line, so the laws are: no two labels overlap, none leaves the plot, none
 * changes places with another, and a label that had room is not moved at all.
 */
const labels = fc.array(
	fc.record({ at: fc.integer({ min: -50, max: 450 }), size: fc.integer({ min: 4, max: 24 }) }),
	{ minLength: 0, maxLength: 12 },
);
const gaps = fc.integer({ min: 0, max: 6 });
const BOUNDS = { min: 0, max: 400 };
const EPS = 1e-6;

/** The room the labels need, touching, with a gap between each two. */
const needed = (wanted: readonly Wanted[], gap: number) =>
	wanted.reduce((sum, w) => sum + w.size, 0) + gap * Math.max(0, wanted.length - 1);

/** Each label's centre and size, top to bottom as placed. */
const placed = (wanted: readonly Wanted[], centres: readonly number[]) =>
	wanted
		.map((w, i) => ({ size: w.size, at: w.at, centre: centres[i] ?? 0 }))
		.toSorted((a, b) => a.centre - b.centre);

/** The least a placed label's top may be: the plot's top, or a gap under the label above it. */
function floorOf(sorted: ReturnType<typeof placed>, i: number, gap: number): number {
	const before = sorted[i - 1];
	return before === undefined ? BOUNDS.min : before.centre + before.size / 2 + gap;
}

/** Every two labels that changed places: one wanted above another and placed below it. */
const swapped = (wanted: readonly Wanted[], centres: readonly number[]) =>
	wanted.flatMap((a, i) =>
		wanted.flatMap((b, j) =>
			a.at < b.at && (centres[i] ?? 0) > (centres[j] ?? 0) + EPS
				? [`${String(i)} / ${String(j)}`]
				: [],
		),
	);

describe("labels moved apart", () => {
	it("no two overlap, and all stay inside, whenever they fit at all", () => {
		fc.assert(
			fc.property(labels, gaps, (wanted, gap) => {
				fc.pre(needed(wanted, gap) <= BOUNDS.max - BOUNDS.min);
				const sorted = placed(wanted, dodge(wanted, { ...BOUNDS, gap }));
				for (const [i, label] of sorted.entries()) {
					expect(label.centre - label.size / 2).toBeGreaterThanOrEqual(
						floorOf(sorted, i, gap) - EPS,
					);
					expect(label.centre + label.size / 2).toBeLessThanOrEqual(BOUNDS.max + EPS);
				}
			}),
		);
	});

	it("no label changes places with another", () => {
		fc.assert(
			fc.property(labels, gaps, (wanted, gap) => {
				expect(swapped(wanted, dodge(wanted, { ...BOUNDS, gap }))).toEqual([]);
			}),
		);
	});

	it("labels that already have room, inside the plot, are not moved", () => {
		fc.assert(
			fc.property(
				fc.array(fc.integer({ min: 30, max: 60 }), { maxLength: 6 }),
				gaps,
				(steps, gap) => {
					// Each label 20 tall, at least 30 from the one before: room for any gap up to 6.
					let at = 20;
					const wanted = steps.map((step) => {
						at += step;
						return { at, size: 20 };
					});
					fc.pre(at <= BOUNDS.max - 10);
					expect(dodge(wanted, { ...BOUNDS, gap })).toEqual(wanted.map((w) => w.at));
				},
			),
		);
	});

	it("moving every label and the plot by the same amount moves the answer by it", () => {
		fc.assert(
			fc.property(labels, gaps, fc.integer({ min: -200, max: 200 }), (wanted, gap, by) => {
				const here = dodge(wanted, { ...BOUNDS, gap });
				const there = dodge(
					wanted.map((w) => ({ ...w, at: w.at + by })),
					{ min: BOUNDS.min + by, max: BOUNDS.max + by, gap },
				);
				for (const [i, centre] of here.entries()) expect(there[i]).toBeCloseTo(centre + by, 6);
			}),
		);
	});

	it("says how many labels of one size fit", () => {
		fc.assert(
			fc.property(fc.integer({ min: 4, max: 40 }), gaps, (size, gap) => {
				const fit = roomFor(size, { ...BOUNDS, gap });
				const all = (count: number) => Array.from({ length: count }, () => ({ at: 0, size }));
				expect(needed(all(fit), gap)).toBeLessThanOrEqual(BOUNDS.max - BOUNDS.min);
				expect(needed(all(fit + 1), gap)).toBeGreaterThan(BOUNDS.max - BOUNDS.min);
			}),
		);
	});
});
