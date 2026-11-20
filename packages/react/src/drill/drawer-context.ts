import { createContext } from "react";

/** The dashboard dialog owns focus for the lifetime of its lazy panel. */
export const InDrillDrawer = createContext(false);
