import { useEffect, useLayoutEffect } from "react";

// What runs before the browser paints: a box measured, a tooltip placed. On a server there is
// no paint, and React 18 warns of a layout effect there.

/**
 * A layout effect in a browser, a plain effect on a server: a server runs neither, but React 18
 * warns of a layout effect there. Chosen once, as a page is either one or the other.
 */
export const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
