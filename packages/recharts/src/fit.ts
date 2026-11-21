import { CHART } from "./parts";

/** A row of bars lying down at its tallest, as the charts kit draws one (`ROW.most`). */
const ROW = 34;

/** The value axis under bars lying down: Recharts' own height for an axis along the bottom. */
const VALUE_AXIS = 30;

/** A legend's line under the axis, when a split has one. */
const LEGEND = 24;

/** The most a chart that fits its rows grows, where no theme says: about sixteen rows. */
export const FIT_MOST = "var(--dd-fit-most, 560px)";

/**
 * How tall bars by category ask to be when the tile is told to fit: a row for each category,
 * with the room above the plot, the value axis under it and the legend's line when there is
 * one. Three rows and no legend are 4 + 3 × 34 + 30 = 136 pixels. Past the most a tile grows,
 * the theme's cap holds the picture, and Recharts draws the rows thinner.
 */
export function lyingHeight(rows: number, legend: boolean): number {
	return CHART.margin.top + CHART.margin.bottom + rows * ROW + VALUE_AXIS + (legend ? LEGEND : 0);
}
