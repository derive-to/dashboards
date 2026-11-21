import { ROW_SIZES } from "@derive-to/dashboards-charts";
import { CHART } from "./parts";

/** A row of bars lying down at its tallest: the charts kit's own, so the two kits cannot drift apart. */
const ROW = ROW_SIZES.most;

/** The value axis under bars lying down: Recharts' own height for an axis along the bottom. */
const VALUE_AXIS = 30;

/** The most a chart that fits its rows grows, where no theme says: about sixteen rows. */
export const FIT_MOST = "var(--dd-fit-most, 560px)";

/**
 * How tall the picture of bars by category asks to be when the tile is told to fit: a row for
 * each category, with the room above the plot and the value axis under it. Three rows are
 * 4 + 3 × 34 + 30 = 136 pixels. A split's legend is no part of it: it is drawn under the
 * picture (`SplitKey`), since its names wrap to as many lines as the width leaves them, and
 * lines counted here as one took the rows' room when they were ten. Past the most a tile
 * grows, the theme's cap holds the picture, and Recharts draws the rows thinner.
 */
export function lyingHeight(rows: number): number {
	return CHART.margin.top + CHART.margin.bottom + rows * ROW + VALUE_AXIS;
}
