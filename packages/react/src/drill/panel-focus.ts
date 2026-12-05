import { type RefObject, useContext, useEffect, useRef, useState } from "react";

import { InHostPanel } from "./host";
import { DrillColumn } from "./modal-context";
import { cellOf, dashboardOf } from "./modal-tile";
import { onPhone } from "./phone";

/** A standalone panel is a named landmark. An embedded panel belongs to the named dialog. */
export function usePanelLandmark(title: string) {
	return useContext(DrillColumn) === undefined ? { "aria-label": title } : { role: "presentation" };
}

/** A dashboard's tile by its widget, in the dashboard the panel is in: where focus goes when what opened the drill is gone. */
const tileOf = (widgetId: string | undefined, board: ParentNode) =>
	widgetId === undefined ? null : cellOf(widgetId, board);

/** Whether focus has moved on purpose outside the panel, to something other than the page. */
function movedAway(inside: HTMLElement | null): boolean {
	const active = document.activeElement;
	return active !== null && active !== document.body && !(inside?.contains(active) ?? false);
}

/** What focus returns to: what opened the drill while it is still there, else its tile's title. */
function returnTarget(back: Element | null, tile: HTMLElement | null) {
	return back instanceof HTMLElement && back.isConnected && back !== document.body
		? back
		: tile?.querySelector<HTMLElement>(".dd-tile-title");
}

/**
 * While the drill is open, its tile is lit; when it closes (Close, Escape, Back at the root),
 * focus goes back to what opened it, or to its tile's heading when that is gone, and on a phone
 * the page scrolls back to the tile instead of its top. A close that moved focus elsewhere on
 * purpose keeps it there.
 */
export function useFocusReturn(
	panel: RefObject<HTMLElement | null>,
	widgetId: string | undefined,
	embedded = false,
) {
	const opener = useRef<Element | null>(null);
	if (opener.current === null && typeof document !== "undefined") {
		opener.current = document.activeElement;
	}
	useEffect(() => {
		if (embedded) return;
		const inside = panel.current;
		// Found now, while the panel is on the page: when it goes, it is in no dashboard to ask.
		const board = dashboardOf(inside);
		const tile = tileOf(widgetId, board);
		if (tile) tile.dataset.drilling = "";
		return () => {
			if (tile) delete tile.dataset.drilling;
			if (movedAway(inside)) return;
			const target = returnTarget(opener.current, tileOf(widgetId, board));
			target?.focus({ preventScroll: true });
			// On a phone the drill was a page of its own: once the dashboard is back, bring the tile
			// it came from into view rather than the page's top.
			if (onPhone())
				requestAnimationFrame(() => {
					(tileOf(widgetId, board) ?? target)?.scrollIntoView({ block: "center" });
				});
		};
	}, [panel, widgetId, embedded]);
}

/**
 * On a phone, a tap first shows the value and a button to see the rows (Rules: no hover there),
 * then the full page. Elsewhere, and in a host's own panel (it has the screen already), the
 * panel opens whole.
 */
export function usePeek(wide: boolean, explicitRecords: boolean): [boolean, () => void] {
	const hosted = useContext(InHostPanel);
	const startFull = wide || explicitRecords || hosted;
	const [peek, setPeek] = useState(() => !startFull && onPhone());
	return [
		peek && !startFull,
		() => {
			setPeek(false);
		},
	];
}
