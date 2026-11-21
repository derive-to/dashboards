import { ROW_SIZES } from "@derive-to/dashboards-charts";
import { CHART } from "./parts";

/** A row of bars lying down at its tallest: the charts kit's own, so the two kits cannot drift apart. */
const ROW = ROW_SIZES.most;

/** The value axis under bars lying down: Recharts' own height for an axis along the bottom. */
const VALUE_AXIS = 30;

/** The most a chart that fits its rows grows, where no theme says: about sixteen rows. */
export const FIT_MOST = "var(--dd-fit-most, 560px)";

/**
 * The room one bar takes of a row where several stand side by side: six pixels of bar, two
 * between it and the next (`BAR_GAP`), and its share of the tenth of the row Recharts leaves
 * at each end.
 */
const BESIDE = 10;

/** The room between two bars side by side in a row. */
export const BAR_GAP = 2;

/**
 * How tall a row is for so many bars side by side: the row every chart of rows has, which
 * holds up to three, or more where the bars need it. Ten in a row of 34 pixels were hairlines.
 */
const rowFor = (beside: number) => Math.max(ROW, beside * BESIDE);

/**
 * How tall the picture of bars by category asks to be when the tile is told to fit: a row for
 * each category, as tall as the bars side by side in it need (`beside`; one where a split
 * stacks), with the room above the plot and the value axis under it. Three rows of one bar are
 * 4 + 3 × 34 + 30 = 136 pixels. A split's legend is no part of it: it is drawn under the
 * picture (`SplitKey`), since its names wrap to as many lines as the width leaves them, and
 * lines counted here as one took the rows' room when they were ten. Past the most a tile
 * grows, the theme's cap holds the picture, and Recharts draws the rows thinner.
 */
export function lyingHeight(rows: number, beside = 1): number {
	return CHART.margin.top + CHART.margin.bottom + rows * rowFor(beside) + VALUE_AXIS;
}
