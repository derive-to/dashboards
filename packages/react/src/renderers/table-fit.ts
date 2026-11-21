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
 * What is known of the least width a table's columns take, drawn one way. A box never reads
 * narrower than what is in it, so columns that fit their box read as wide as the box, and say
 * only that they need no more: the narrowest box they were seen to fit (`fitsAt`). Columns that
 * run over their box read as wide as they need: that is their width exactly (`exact`), in any
 * box.
 */
type Known = { exact?: number; fitsAt?: number };

/**
 * What is known of a table's columns as they are, and drawn tighter. The answer they were
 * measured for is kept with it: another answer's columns are other widths.
 */
type Need = { of: unknown; columns: Known; tight: Known };

const nothingOf = (of: unknown): Need => ({ of, columns: {}, tight: {} });

/** What a draw in a box teaches: the columns' exact width when they ran over it, else that they fit it. */
function learned(known: Known, box: { needs: number; inside: number }): Known {
	if (box.needs > box.inside) return { exact: box.needs };
	return { ...known, fitsAt: Math.min(known.fitsAt ?? box.inside, box.inside) };
}

/** What is known of the widths after a draw of `of` in a layout, in a box. */
function needAfter(
	known: Need,
	drawn: { of: unknown; layout: string | undefined; needs: number; inside: number },
): Need {
	const kept = known.of === drawn.of ? known : nothingOf(drawn.of);
	// Cards have no columns to measure: what was measured before them stands.
	if (drawn.layout === "cards") return kept;
	const way = drawn.layout === "tight" ? "tight" : "columns";
	return { ...kept, [way]: learned(kept[way], drawn) };
}

/** Whether columns fit a box, by what is known of them; undefined until they are drawn in one that tells. */
function fitsIn(known: Known, width: number): boolean | undefined {
	if (known.exact !== undefined) return known.exact <= width;
	return known.fitsAt !== undefined && known.fitsAt <= width ? true : undefined;
}

/**
 * How a table is drawn in a box, from what is known of its columns. A layout not yet known to
 * fit or not is drawn to find out: plain columns first, then tighter, and only when neither
 * fits are the columns given up. Tighter is tried however much too wide the columns are: it
 * breaks long words, so no share of their width says what it saves, and only a draw can. The
 * try is paid once an answer, since what is known is true of the columns in any box; and so the
 * layout a box ends in is its width's alone, whatever widths it had before.
 */
function fitOf(need: Need, width: number): Fit {
	if (fitsIn(need.columns, width) !== false) return "columns";
	if (fitsIn(need.tight, width) !== false) return "tight";
	return width < CARDS_UNDER ? "cards" : "scroll";
}

/**
 * How a table fits the box around it, measured after every draw and whenever the box changes
 * size: the table's ref, and how it is drawn. A new `of` (another answer) is measured afresh,
 * as columns first.
 */
export function useFit(of: unknown) {
	const table = useRef<HTMLTableElement>(null);
	const need = useRef<Need>(nothingOf(of));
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
		const inside = box.clientWidth;
		need.current = needAfter(need.current, { of, layout, needs: box.scrollWidth, inside });
		setFit(fitOf(need.current, inside));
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
