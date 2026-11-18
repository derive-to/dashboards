import { useState } from "react";
import type { Boxed } from "./pointer";
import { useClientLayoutEffect } from "./useClientLayoutEffect";

// A chart is laid out for its size in pixels, so it measures the box it is given. A size the
// caller states is used as it is: a fixed size (a test, a server, a printed page) needs no
// observer at all. A measured box is drawn at most once a frame: the first size it is told in
// a frame is drawn at once, so a picture never waits a frame it need not, and any more told in
// that frame wait for the next, where only the last of them is drawn.

export type Size = { width: number; height: number };

/**
 * What tells a box's sizes on, at most once a frame, and how to stop it. Where a page has no
 * frames to ask for, every size is told at once.
 */
function oncePerFrame(tell: (size: Size) => void) {
	const framed = typeof requestAnimationFrame === "function";
	let frame: number | undefined;
	let waiting: Size | undefined;
	const report = (size: Size) => {
		if (frame !== undefined) {
			waiting = size;
			return;
		}
		tell(size);
		if (framed) frame = requestAnimationFrame(next);
	};
	/** The frame after a size was told: a size that came since is told now, and has a frame of its own. */
	function next() {
		frame = undefined;
		const size = waiting;
		waiting = undefined;
		if (size !== undefined) report(size);
	}
	const stop = () => {
		if (frame !== undefined) cancelAnimationFrame(frame);
		frame = undefined;
		waiting = undefined;
	};
	return { report, stop };
}

/** A box's size: as given, else as measured, rounded down to whole pixels. */
export function useSize(
	ref: Boxed<HTMLElement>,
	given: { width?: number | undefined; height?: number | undefined },
): Size | undefined {
	const [measured, setMeasured] = useState<Partial<Size>>({});
	const fixed = given.width !== undefined && given.height !== undefined;
	useClientLayoutEffect(() => {
		const element = ref.current;
		if (fixed || element === null || typeof ResizeObserver === "undefined") return;
		const { report, stop } = oncePerFrame((size) => {
			// The same size again is no change: a new object would draw the chart again.
			setMeasured((was) => (was.width === size.width && was.height === size.height ? was : size));
		});
		const observer = new ResizeObserver(([entry]) => {
			if (entry === undefined) return;
			const { width, height } = entry.contentRect;
			report({ width: Math.floor(width), height: Math.floor(height) });
		});
		observer.observe(element);
		return () => {
			observer.disconnect();
			stop();
		};
	}, [ref, fixed]);
	const width = given.width ?? measured.width;
	const height = given.height ?? measured.height;
	return width === undefined || height === undefined || width <= 0 || height <= 0
		? undefined
		: { width, height };
}
