import { createContext } from "react";

/** A panel inside the dashboard's drill modal is not a landmark of its own: the dialog is named. */
export const InDrillModal = createContext(false);

/**
 * Whether the tile the drill opened from is drawn beside the panel, title and all. The panel's
 * head then leaves the title to the tile; with no tile beside it (a phone, a window with no
 * room, a tile on another tab) the head says which tile the drill is of.
 */
export const TileBeside = createContext(false);
