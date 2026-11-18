import { startTransition, useState } from "react";
import type { Boxed } from "./pointer";
import { useClientLayoutEffect } from "./useClientLayoutEffect";

// Measure the first visible box immediately. A live resize keeps the previous picture while
// the pointer is moving, then draws once at the settled size. A collapsed box is reported
// immediately so the accessible table remains available in a hidden tab.
export type Size = { width: number; height: number };
const SETTLE_MS = 120;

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
		let timer: ReturnType<typeof setTimeout> | undefined;
		let last: Size | undefined;
		const observer = new ResizeObserver(([entry]) => {
			if (entry === undefined) return;
			const { width, height } = entry.contentRect;
			const size = { width: Math.floor(width), height: Math.floor(height) };
			if (last?.width === size.width && last.height === size.height) return;
			clearTimeout(timer);
			if (last === undefined || Math.min(last.width, last.height, size.width, size.height) <= 0)
				setMeasured(size);
			else
				timer = setTimeout(() => {
					startTransition(() => {
						setMeasured(size);
					});
				}, SETTLE_MS);
			last = size;
		});
		observer.observe(element);
		return () => {
			observer.disconnect();
			clearTimeout(timer);
		};
	}, [ref, fixed]);
	const width = given.width ?? measured.width;
	const height = given.height ?? measured.height;
	return width === undefined || height === undefined ? undefined : { width, height };
}
