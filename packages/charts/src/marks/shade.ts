import type { Paint } from "../scene/types";
import { MARK, seriesPaint } from "../theme";

// How strong one hue is laid on a cell that is shaded by its value: a heat grid's cells, a
// treemap's. The ramp runs from the palest to the deepest the cell's words still read on, eased
// so low values lie further apart than high ones. Every kind that shades cells in one hue takes
// both rules here, so a cell of one value reads the same in both.

/**
 * How strong a cell's hue is, from the palest to `deepest`, for its shade from 0 to 1: eased
 * (`MARK.heatEase`), so low values lie further apart than high ones. A hue thinly laid over a
 * surface, most of all a dark one, changes least where it is faintest, and low cells would
 * otherwise read as one.
 */
export const strengthOf = (shade: number, deepest: number) =>
	MARK.palest + (deepest - MARK.palest) * shade ** MARK.heatEase;

/**
 * How deep the deepest cell may go with its words on it, for the colours its cells wear: the
 * palette's first two take the ink further than the others do, which the palette law holds;
 * any other colour among them stops where every colour of the six still reads.
 */
export const deepestOn = (paints: readonly Paint[]) =>
	paints.every((paint) => paint === seriesPaint(0) || paint === seriesPaint(1))
		? MARK.deepest
		: MARK.deepestAny;
