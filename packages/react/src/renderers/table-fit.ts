import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

// How a table is drawn in the room it has. Only the browser knows how wide a column is, so the
// room is measured, not guessed from a width: a table whose columns fit is drawn in columns;
// one a little too wide is first drawn tighter, still in columns; one whose columns do not fit
// a narrow box even so becomes cards, a row each; and in a wider box it keeps its columns and
// scrolls sideways under its first, since a card that wide parts each value from the ones it is
// read against.

/** A server has no layout to measure: there the effect waits for the browser. */
const useLayout = typeof document === "undefined" ? useEffect : useLayoutEffect;

/**
 * How a table is drawn: in columns that fit, in tighter columns (column names over two lines,
 * shorter bars), as cards, or in columns that scroll sideways.
 */
export type Fit = "columns" | "tight" | "cards" | "scroll";

/** The width under which a table whose columns do not fit is drawn as cards. */
const CARDS_UNDER = 480;

/**
 * The width a table's columns take, by how they are drawn: as they are, and tighter once that
 * has been tried. Measured while drawn so, and kept while the table is drawn another way. The
 * answer they were measured for is kept with them: another answer's columns are other widths.
 */
type Need = { of: unknown; columns: number; tight?: number };

/** What is known of the widths after a draw of `of` in a layout whose columns took `width`. */
function needAfter(known: Need, drawn: { of: unknown; layout: string | undefined; width: number }) {
	const kept: Need = known.of === drawn.of ? known : { of: drawn.of, columns: 0 };
	if (drawn.layout === "tight") return { ...kept, tight: drawn.width };
	// Cards have no columns to measure: what was measured before them stands.
	return drawn.layout === "cards" ? kept : { ...kept, columns: drawn.width };
}

/**
 * How much wider than its box a table's columns may be for tighter to be worth a try. Tighter
 * saves about a fifth of their width, and a try is a draw and a whole layout of the rows: past
 * a third over, it could not fit, and the try would only be paid for on every answer.
 */
const TIGHT_REACH = 1.34;

/** Whether a table drawn tighter fits its box, or is still worth drawing so to find out. */
const tightFits = (need: Need, width: number) =>
	need.tight === undefined ? need.columns <= width * TIGHT_REACH : need.tight <= width;

/**
 * How a table is drawn in a box, from what its columns take. Tighter is tried (drawn, then
 * measured) before the columns are given up, where it could fit (`TIGHT_REACH`); it is kept
 * where it fits and plain columns do not.
 */
const fitOf = (need: Need, width: number): Fit => {
	if (need.columns <= width) return "columns";
	if (tightFits(need, width)) return "tight";
	return width < CARDS_UNDER ? "cards" : "scroll";
};

/**
 * How a table fits the box around it, measured after every draw and whenever the box changes
 * size: the table's ref, and how it is drawn. A new `of` (another answer) is measured afresh,
 * as columns first.
 */
export function useFit(of: unknown) {
	const table = useRef<HTMLTableElement>(null);
	const need = useRef<Need>({ of, columns: 0 });
	const [fit, setFit] = useState<Fit>("columns");
	const [seen, setSeen] = useState(of);
	if (seen !== of) {
		setSeen(of);
		setFit("columns");
	}
	const measure = useCallback(() => {
		const box = table.current?.parentElement;
		if (table.current === null || box === null || box === undefined) return;
		const layout = table.current.dataset["layout"];
		need.current = needAfter(need.current, { of, layout, width: box.scrollWidth });
		setFit(fitOf(need.current, box.clientWidth));
	}, [of]);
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
