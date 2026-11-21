import type { KeyboardEvent } from "react";

// The keys of a tab strip, as the ARIA tabs pattern asks with manual activation: the arrows
// move focus to the next and the previous tab and wrap, Home and End go to the first and the
// last, and Enter or Space (the tab's own button) selects it. Focus alone never selects, since
// selecting a tab asks the server for its tiles.

type Move = (at: number, count: number) => number;

/** Where each key moves focus from the tab at `at`, in reading order. */
const MOVES: Readonly<Record<string, Move>> = {
	next: (at, count) => (at + 1) % count,
	previous: (at, count) => (at - 1 + count) % count,
	Home: () => 0,
	End: (_, count) => count - 1,
};

/** The move a key asks for: on a right-to-left page the right arrow goes back. */
function moveOf(key: string, rtl: boolean): Move | undefined {
	if (key === "ArrowRight") return MOVES[rtl ? "previous" : "next"];
	if (key === "ArrowLeft") return MOVES[rtl ? "next" : "previous"];
	return key === "Home" || key === "End" ? MOVES[key] : undefined;
}

/**
 * Moves focus between the tabs inside the strip the key was pressed in. A key pressed anywhere
 * but on a tab (a menu button, Add tab, a name being edited) is left alone.
 */
export function onTabKey(event: KeyboardEvent<HTMLElement>) {
	const strip = event.currentTarget;
	const tabs = [...strip.querySelectorAll<HTMLElement>('[role="tab"]')];
	const at = tabs.findIndex((tab) => tab === event.target);
	const move = moveOf(event.key, getComputedStyle(strip).direction === "rtl");
	if (at === -1 || move === undefined || event.defaultPrevented) return;
	event.preventDefault();
	tabs[move(at, tabs.length)]?.focus();
}
