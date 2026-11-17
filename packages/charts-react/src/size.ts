import { type RefObject, useEffect, useLayoutEffect, useState } from "react";

// A chart is laid out for its size in pixels, so it measures the box it is given. A size the
// caller states is used as it is: a fixed width (a test, a server, a printed page) needs no
// observer at all.

export type Size = { width: number; height: number };

/**
 * A layout effect in a browser, a plain effect on a server: a server runs neither, but React 18
 * warns of a layout effect there. Chosen once, as a page is either one or the other.
 */
export const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** A box's size: as given, else as measured, rounded down to whole pixels. */
export function useSize(
	ref: RefObject<HTMLElement | null>,
	given: { width?: number | undefined; height?: number | undefined },
): Size | undefined {
	const [measured, setMeasured] = useState<Partial<Size>>({});
	const fixed = given.width !== undefined && given.height !== undefined;
	useClientLayoutEffect(() => {
		const element = ref.current;
		if (fixed || element === null || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(([entry]) => {
			if (entry === undefined) return;
			const width = Math.floor(entry.contentRect.width);
			const height = Math.floor(entry.contentRect.height);
			// The same size again is no change: a new object would draw the chart again.
			setMeasured((was) =>
				was.width === width && was.height === height ? was : { width, height },
			);
		});
		observer.observe(element);
		return () => {
			observer.disconnect();
		};
	}, [ref, fixed]);
	const width = given.width ?? measured.width;
	const height = given.height ?? measured.height;
	return width === undefined || height === undefined || width <= 0 || height <= 0
		? undefined
		: { width, height };
}
