import { type PointerEvent, type RefObject, useRef, useState } from "react";

/** How far a press moves before it is a drag: less is a press that picks the tab. */
const SLOP = 5;

/** The place, among the other tabs as they are drawn, that a tab let go at `x` takes. */
function placeAt(strip: HTMLElement, id: string, x: number): number {
	const rtl = getComputedStyle(strip).direction === "rtl";
	const others = [...strip.querySelectorAll<HTMLElement>('[role="tab"]')].filter(
		(tab) => tab.dataset["tab"] !== id,
	);
	const at = others.findIndex((tab) => {
		const { left, width } = tab.getBoundingClientRect();
		const middle = left + width / 2;
		return rtl ? x > middle : x < middle;
	});
	return at === -1 ? others.length : at;
}

/**
 * A tab dragged along its strip: `to` is the place it would take, and letting go there drops it.
 * A finger scrolls the strip instead, and the keyboard has the tab's menu for the same move.
 */
export function useTabDrag(
	strip: RefObject<HTMLElement | null>,
	onDrop: (id: string, to: number) => void,
) {
	const press = useRef<{ id: string; x: number } | undefined>(undefined);
	const [drag, setDrag] = useState<{ id: string; to: number }>();
	const end = () => {
		press.current = undefined;
		setDrag(undefined);
	};
	const handlers = (id: string) => ({
		onPointerDown: (event: PointerEvent<HTMLElement>) => {
			if (event.button !== 0 || event.pointerType === "touch") return;
			press.current = { id, x: event.clientX };
		},
		onPointerMove: (event: PointerEvent<HTMLElement>) => {
			const from = press.current;
			if (from === undefined || strip.current === null) return;
			if (drag === undefined && Math.abs(event.clientX - from.x) < SLOP) return;
			// Held from here on, so the click that ends a drag is on this tab and picks nothing else.
			event.currentTarget.setPointerCapture?.(event.pointerId);
			setDrag({ id, to: placeAt(strip.current, id, event.clientX) });
		},
		onPointerUp: () => {
			if (drag !== undefined) onDrop(drag.id, drag.to);
			end();
		},
		onPointerCancel: end,
	});
	return { drag, handlers };
}
