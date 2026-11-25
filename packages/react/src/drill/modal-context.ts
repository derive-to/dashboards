import type { DrillCrumb, DrillState } from "@derive-to/dashboards-core";
import { createContext } from "react";

/** A panel inside the dashboard's drill modal is not a landmark of its own: the dialog is named. */
export const InDrillModal = createContext(false);

/**
 * Whether the tile the drill opened from is drawn beside the panel, title and all. The panel's
 * head then leaves the title to the tile; with no tile beside it (a phone, a window with no
 * room, a tile on another tab) the head says which tile the drill is of.
 */
export const TileBeside = createContext(false);

/**
 * Where the panel draws the step over time: the picture's side of the dashboard's modal, under
 * the tile. `undefined` where there is no such side (a phone, a narrow window, a panel a host
 * placed), and Over time is then one of the panel's own views; `null` until the side is on
 * the page.
 */
export const DrillPicture = createContext<HTMLElement | null | undefined>(undefined);

/**
 * Makes the link to the dashboard as it is shown, its drill with it. Given where a dashboard
 * draws the drill and offers Share: its own Share is behind the modal then, out of reach, so
 * the panel's head offers it.
 */
export const DrillLink = createContext<(() => string) | undefined>(undefined);

/**
 * Tells the dashboard what a drill's first step is, as its answer names it: the field and the
 * value. A drill no click here opened (a link, Back to another row's) has no mark kept for it,
 * and this is what its tile's row is found by.
 */
export const DrillNamed = createContext<(state: DrillState, first: DrillCrumb | undefined) => void>(
	() => {
		// Outside a dashboard no tile is waiting to hear.
	},
);

/**
 * The marks beside the one the drill is of, in the order their tile reads them: which of them
 * this is, how many there are, and a way to the one before or after. Absent where the drill is
 * of no mark, or its tile has no other.
 */
export type Siblings = {
	/** This mark's place among them, from 0. */
	at: number;
	count: number;
	/** Moves the drill to the mark `by` places on; nothing past either end. */
	step: (by: -1 | 1) => void;
};
export const DrillSiblings = createContext<Siblings | undefined>(undefined);
