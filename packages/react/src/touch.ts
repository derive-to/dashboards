import { type PointerEvent, useCallback, useRef, useState } from "react";

// The touch model of every chart: a finger has no hover, so its first tap on a mark shows the
// value and a tap on the mark shown opens it. A mouse or a key opens at once; a finger dragged
// along a plot shows what it passes and opens nothing.

/** Whether a tap opens its mark; when not, it shows the mark's value. */
export const tapOpens = (tap: { finger: boolean; moved: boolean; shown: boolean }): boolean =>
	!tap.finger || (tap.shown && !tap.moved);

/** The touch model for a kit that hears its marks' clicks itself: the mark shown, and a stable `tap`. */
export function useTapPreview<T>(same: (a: T, b: T) => boolean = Object.is): {
	shown: T | null;
	tap: (mark: T, open: () => void) => void;
	handlers: { onPointerDownCapture: (event: PointerEvent) => void; onKeyDownCapture: () => void };
} {
	const finger = useRef(false);
	const [shown, setShown] = useState<T | null>(null);
	const latest = useRef(shown);
	latest.current = shown;
	const tap = useCallback(
		(mark: T, open: () => void) => {
			const was = latest.current;
			const opens = tapOpens({
				finger: finger.current,
				moved: false,
				shown: was !== null && same(was, mark),
			});
			finger.current = false;
			setShown(opens ? null : mark);
			if (opens) open();
		},
		[same],
	);
	const clear = (touch: boolean) => {
		finger.current = touch;
		if (!touch) setShown(null);
	};
	return {
		shown,
		tap,
		handlers: {
			onPointerDownCapture: (event: PointerEvent) => {
				clear(event.pointerType === "touch");
			},
			onKeyDownCapture: () => {
				clear(false);
			},
		},
	};
}
