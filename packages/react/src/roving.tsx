import {
	type FocusEvent,
	type KeyboardEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
} from "react";

// The keyboard model of every tile: its marks are one tab stop, as a grid is in React Aria.
// Tab reaches one mark of a tile and leaves the tile on the next press; arrow keys move
// between its marks, Home and End go to the first and the last of a table row (with Ctrl, of
// the whole tile, as in an ARIA grid), and the mark last moved to is the one Tab comes back to.
// A mark says it is one by `data-roving` (a drill mark does: `drill.props`), so a tile of the
// host's own joins the model by spreading those props, and a table, a list and a number tile
// share it. Up and Down move by line: a table row, or the mark itself where it is not in a
// table, so a list moves one row at a time. The tile's own buttons (Rows, CSV) are its last
// line (`data-roving-actions`): one more arrow press past the data, never more tab stops.

/** The attribute a mark carries to be one of its tile's stops. */
const ROVING = "data-roving";

/** What holds a tile's own buttons, after its marks. */
const ACTIONS = "[data-roving-actions]";

/** What makes a line of marks: a table row, or the tile's buttons. */
const LINE = `tr, ${ACTIONS}`;

const isAction = (item: HTMLElement) => item.closest(ACTIONS) !== null;

/**
 * Whether a mark is there to be reached: a button a narrow tile folds away or that is off is not,
 * and one only faded until a pointer comes is. A browser that cannot say what it shows (Safari
 * before 17.4) has them all.
 */
const isShown = (item: HTMLElement) =>
	!item.matches(":disabled") && ("checkVisibility" in item ? item.checkVisibility() : true);

/** The marks of a group in reading order, then its own buttons: not those hidden, nor those of a group inside it. */
function itemsOf(root: HTMLElement): HTMLElement[] {
	const items = [...root.querySelectorAll<HTMLElement>(`[${ROVING}]`)].filter(
		(item) => item.parentElement?.closest("[data-roving-group]") === root && isShown(item),
	);
	return [...items.filter((item) => !isAction(item)), ...items.filter((item) => isAction(item))];
}

/** The marks by line: a table row's marks together, any other mark on a line of its own. */
function linesOf(items: readonly HTMLElement[]): HTMLElement[][] {
	const lines: HTMLElement[][] = [];
	let last: Element | undefined;
	for (const item of items) {
		const line = item.closest(LINE) ?? item;
		if (line === last) lines.at(-1)?.push(item);
		else lines.push([item]);
		last = line;
	}
	return lines;
}

/** The mark one line up or down from the one at `at`, at its place along the line or the line's last. */
function byLine(items: readonly HTMLElement[], at: number, way: 1 | -1) {
	const from = items[at];
	const lines = linesOf(items);
	const on = lines.findIndex((line) => from !== undefined && line.includes(from));
	const place = from === undefined ? 0 : (lines[on]?.indexOf(from) ?? 0);
	const line = lines[on + way];
	return line?.[Math.min(place, line.length - 1)];
}

/** The tile's marks, without its own buttons. */
const marksOf = (items: readonly HTMLElement[]) => items.filter((item) => !isAction(item));

/** The marks on the line of the one at `at`: its row's (or the buttons'), else every mark in no row. */
function rowOf(items: readonly HTMLElement[], at: number): readonly HTMLElement[] {
	const line = items[at]?.closest(LINE);
	return line === null || line === undefined
		? items.filter((item) => item.closest(LINE) === null)
		: items.filter((item) => item.closest(LINE) === line);
}

type Move = (items: readonly HTMLElement[], at: number) => HTMLElement | undefined;

/** Where each key moves focus from the mark at `at`: undefined at an end. */
const MOVES: Readonly<Record<string, Move>> = {
	ArrowRight: (items, at) => items[at + 1],
	ArrowLeft: (items, at) => items[at - 1],
	ArrowDown: (items, at) => byLine(items, at, 1),
	ArrowUp: (items, at) => byLine(items, at, -1),
	Home: (items, at) => rowOf(items, at)[0],
	End: (items, at) => rowOf(items, at).at(-1),
	"Ctrl+Home": (items) => marksOf(items)[0],
	"Ctrl+End": (items) => marksOf(items).at(-1),
};

/** A key as `MOVES` names it: with Ctrl (or Command) before it when held. */
const keyName = (event: KeyboardEvent) =>
	event.ctrlKey || event.metaKey ? `Ctrl+${event.key}` : event.key;

/** Where a key moves focus from a mark: undefined for a key that does not move it, or at an end. */
function nextItem(items: readonly HTMLElement[], from: HTMLElement, key: string) {
	const at = items.indexOf(from);
	const move = Object.hasOwn(MOVES, key) ? MOVES[key] : undefined;
	return at === -1 || move === undefined ? undefined : move(items, at);
}

/**
 * A group's marks as one tab stop, as props for the element that holds them. It keeps exactly
 * one mark reachable by Tab (the one last focused, else the first), as marks come and go: a
 * sort, more rows, a new answer, a tile too narrow for its buttons.
 */
export function useRoving<T extends HTMLElement>() {
	const root = useRef<T>(null);
	const active = useRef<HTMLElement | null>(null);
	const settle = useCallback(() => {
		const group = root.current;
		if (group === null) return;
		const items = itemsOf(group);
		// Only a mark that was focused keeps the stop: a button drawn before the answer does not
		// hold it from the answer's first mark.
		const held = active.current;
		const reached = held !== null && items.includes(held) ? held : items[0];
		for (const item of group.querySelectorAll<HTMLElement>(`[${ROVING}]`)) {
			if (item.parentElement?.closest("[data-roving-group]") !== group) continue;
			const stop = item === reached ? 0 : -1;
			if (item.tabIndex !== stop) item.tabIndex = stop;
		}
	}, []);
	useEffect(() => {
		settle();
		const group = root.current;
		if (group === null) return;
		const watch = new MutationObserver(settle);
		watch.observe(group, { childList: true, subtree: true, attributeFilter: ["disabled"] });
		const resized = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(settle);
		resized?.observe(group);
		return () => {
			watch.disconnect();
			resized?.disconnect();
		};
	}, [settle]);
	const onFocus = (event: FocusEvent<T>) => {
		if (!(event.target instanceof HTMLElement) || !event.target.hasAttribute(ROVING)) return;
		active.current = event.target;
		settle();
	};
	const onKeyDown = (event: KeyboardEvent<T>) => {
		// A mark's own keys (Enter opens it) and a group inside that moves its own focus come first.
		const group = root.current;
		if (event.defaultPrevented || group === null || !(event.target instanceof HTMLElement)) return;
		const next = nextItem(itemsOf(group), event.target, keyName(event));
		if (next === undefined) return;
		event.preventDefault();
		next.focus();
	};
	return { ref: root, "data-roving-group": "", onFocus, onKeyDown };
}

/** Marks as one tab stop (`useRoving`) in a `div` of their own, for a page of the host's. */
export function Roving({ children, className }: { children: ReactNode; className?: string }) {
	const roving = useRoving<HTMLDivElement>();
	return (
		<div className={className} {...roving}>
			{children}
		</div>
	);
}
