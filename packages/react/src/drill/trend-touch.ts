import { type MouseEvent, type PointerEvent, useRef, useState } from "react";

/** A finger previews the value before opening its sealed selection. Mouse and keyboard activate directly. */
export function useTouchPreview() {
	const touch = useRef(false);
	const [selected, select] = useState<number | null>(null);
	return {
		selected,
		handlers: {
			onPointerDownCapture: (e: PointerEvent) => {
				touch.current = e.pointerType === "touch";
				if (!touch.current) select(null);
			},
			onKeyDownCapture: () => {
				touch.current = false;
				select(null);
			},
			onClickCapture: (e: MouseEvent) => {
				if (!touch.current || e.detail === 0 || !(e.target instanceof Element)) return;
				touch.current = false;
				const mark = e.target.closest<HTMLElement>("[tabindex]");
				if (mark === null) return;
				const index = mark.closest("li")?.dataset["index"];
				if (index === undefined || Number(index) === selected) return;
				e.preventDefault();
				e.stopPropagation();
				select(Number(index));
				mark.focus({ preventScroll: true });
			},
		},
	};
}
