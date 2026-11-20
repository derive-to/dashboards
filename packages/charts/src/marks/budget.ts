// The mark budget, the one limit every kind goes through: however much data it is given, a
// picture draws at most so many points along its paths and so many shapes (bars, cells, dots)
// a pixel column of its width. More would change nothing a reader sees. A pointer, a key and
// the reader's table still reach every value (`scene/lazy.ts`).

export const POINTS_PER_COLUMN = 32;
export const SHAPES_PER_COLUMN = 16;

/** The most shapes a picture of a width draws. */
export const shapesFor = (width: number): number =>
	SHAPES_PER_COLUMN * Math.max(1, Number.isFinite(width) ? Math.floor(width) : 1);

/**
 * How many pixels wide a thinning column (`marks/thin.ts`) must be for paths going through
 * `points` points a place, each keeping at most `kept` places a column, at `density` places a
 * pixel: one while they fit, else as wide as it takes.
 */
export function thinningStep(points: number, kept: number, density: number): number {
	if (!(points * density > POINTS_PER_COLUMN)) return 1;
	return Math.ceil((points * kept) / POINTS_PER_COLUMN);
}

/** How wide a column of `parts` shapes filling `fill` of its stretch is drawn, to keep to the budget. */
export const columnWidth = (parts: number, fill: number): number =>
	Math.max(1, (parts * fill) / SHAPES_PER_COLUMN);
