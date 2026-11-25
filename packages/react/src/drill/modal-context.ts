import { createContext } from "react";

/** A panel inside the dashboard's drill modal is not a landmark of its own: the dialog is named. */
export const InDrillModal = createContext(false);
