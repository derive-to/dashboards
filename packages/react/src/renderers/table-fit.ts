import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

// How a table is drawn in the room it has. Only the browser knows how wide a column is, so the
// room is measured, not guessed from a width: a table whose columns fit is drawn in columns;
// one whose columns do not fit a narrow box becomes cards, a row each; and in a wider box it
// keeps its columns and scrolls sideways under its first, since a card that wide parts each
// value from the ones it is read against.

/** A server has no layout to measure: there the effect waits for the browser. */
const useLayout = typeof document === "undefined" ? useEffect : useLayoutEffect;

/** How a table is drawn: in columns that fit, as cards, or in columns that scroll sideways. */
export type Fit = "columns" | "cards" | "scroll";

/** The width under which a table whose columns do not fit is drawn as cards. */
export const CARDS_UNDER = 480;

/** How a table is drawn, from whether its columns are wider than its box and how wide the box is. */
export const fitOf = (over: boolean, width: number): Fit => {
	if (!over) return "columns";
	return width < CARDS_UNDER ? "cards" : "scroll";
};

/**
 * How a table fits the box around it, measured after every draw and whenever the box changes
 * size: the table's ref, and how it is drawn. A new `of` (another answer) is measured afresh,
 * as columns first.
 */
export function useFit(of: unknown) {
	const table = useRef<HTMLTableElement>(null);
	// The width the columns take: measured while they are drawn, kept while the table is cards.
	const need = useRef(0);
	const [fit, setFit] = useState<Fit>("columns");
	const [seen, setSeen] = useState(of);
	if (seen !== of) {
		setSeen(of);
		setFit("columns");
	}
	const measure = useCallback(() => {
		const box = table.current?.parentElement;
		if (table.current === null || box === null || box === undefined) return;
		if (table.current.dataset["layout"] !== "cards") need.current = box.scrollWidth;
		setFit(fitOf(need.current > box.clientWidth, box.clientWidth));
	}, []);
	useLayout(measure);
	useLayout(() => {
		const box = table.current?.parentElement;
		if (box === null || box === undefined || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(measure);
		observer.observe(box);
		return () => {
			observer.disconnect();
		};
	}, [measure]);
	// The ref's type is React's own for the version in use: 18 and 19 name it differently.
	return [table, fit] as const;
}

/**
 * Gives a cut text its whole self as its title, when the pointer comes over it; a text that
 * is all in sight gets none. Read from the element, since only the browser knows what was cut.
 */
export function nameCut(event: { target: EventTarget }): void {
	const { target } = event;
	if (!(target instanceof HTMLElement) || !target.classList.contains("dd-table-text")) return;
	if (target.scrollWidth > target.clientWidth) target.title = target.textContent;
	else target.removeAttribute("title");
}
