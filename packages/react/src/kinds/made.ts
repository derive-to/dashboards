import type { TileRenderer } from "../renderers/props";
import type { KindView } from "./types";

// A kind's view is drawn wherever a renderer is: the board, one tile on a page, the builder's
// preview. It is made a renderer once, and the parts that ask what a kind reads and how it is
// edited find the view on it.

const VIEW = Symbol("kind view");
type Made = TileRenderer & { readonly [VIEW]?: KindView };

/** A renderer that remembers the view it draws. */
export const madeFrom = (view: KindView, draw: TileRenderer): TileRenderer =>
	Object.assign(draw, { [VIEW]: view });

/** The view a renderer was made from; none for a renderer given as one. */
export const viewOf = (renderer: Made | undefined): KindView | undefined => renderer?.[VIEW];
