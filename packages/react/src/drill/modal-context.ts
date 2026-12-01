import type { DrillCrumb, DrillState, TileAnswer } from "@derive-to/dashboards-core";
import { createContext, type ReactNode } from "react";
import type { MarksAbove } from "./marks-above";
import type { OpenedMark } from "./props";

/**
 * What the dashboard's modal gives the panel inside it; undefined outside one. A panel inside
 * the modal is not a landmark of its own: the dialog is named. `top`: the picture over the
 * details, which keeps the tile in view while what is behind its mark is read: the tile's
 * chart drawn again, or its marks as a row of columns; the panel draws it between its top row
 * and its subject. `marksAbove`: the
 * arrows along the tile's marks sit in the top row, where nothing scrolls or moves them; with
 * no modal around the panel (a panel a host placed) and on a phone they sit beside the field's
 * label. `busy`: the panel says whether an answer is on its way, so the sheet keeps its height
 * until it lands. `toTop`: puts the column at its top, for a new step.
 */
export type InModal = {
	top: ReactNode;
	marksAbove: boolean;
	busy: (busy: boolean) => void;
	toTop: () => void;
};
export const DrillColumn = createContext<InModal | undefined>(undefined);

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

/**
 * The drill's tile as a row of columns (`marks-above.ts`): its answer, its marks of the line
 * the drill is of with the one held, and the way to another of them. Absent where the drill is
 * of no tile on this dashboard, or its tile has no marks to draw so.
 */
export type Above = {
	answer: Pick<TileAnswer, "columns" | "time">;
	above: MarksAbove;
	go: (mark: OpenedMark) => void;
};
export const DrillAbove = createContext<Above | undefined>(undefined);
