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

/** How deep a colour may go with words on it: its palette place's own depth, else the depth every colour holds. */
const deepestOf = (paint: Paint) => {
	const place = MARK.deepestBy.findIndex((_depth, at) => seriesPaint(at) === paint);
	return MARK.deepestBy[place] ?? MARK.deepestAny;
};

/**
 * How deep the deepest cell may go with its words on it, for the colours its cells wear: each
 * palette colour goes as deep as the ink still reads on it in the light theme and the dark
 * (`MARK.deepestBy`, which the palette law holds), and cells of several colours stop at the
 * shallowest of theirs, so one shade means one value whatever its hue.
 */
export const deepestOn = (paints: readonly Paint[]) =>
	Math.min(MARK.deepest, ...paints.map((paint) => deepestOf(paint)));
