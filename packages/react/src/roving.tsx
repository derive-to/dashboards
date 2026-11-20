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
// between its marks, Home and End go to the first and the last, and the mark last moved to is
// the one Tab comes back to. A mark says it is one by `data-roving` (a drill mark does:
// `drill.props`), so a tile of the host's own joins the model by spreading those props, and a
// table, a list and a number tile share it. Up and Down move by line: a table row, or the
// mark itself where it is not in a table, so a list moves one row at a time.

/** The attribute a mark carries to be one of its tile's stops. */
export const ROVING = "data-roving";

/** The marks of a group, in reading order: not those of a group inside it. */
function itemsOf(root: HTMLElement): HTMLElement[] {
	return [...root.querySelectorAll<HTMLElement>(`[${ROVING}]`)].filter(
		(item) => item.parentElement?.closest("[data-roving-group]") === root,
	);
}

/** The marks by line: a table row's marks together, any other mark on a line of its own. */
function linesOf(items: readonly HTMLElement[]): HTMLElement[][] {
	const lines: HTMLElement[][] = [];
	let last: Element | undefined;
	for (const item of items) {
		const line = item.closest("tr") ?? item;
		if (line === last) lines.at(-1)?.push(item);
		else lines.push([item]);
		last = line;
	}
	return lines;
}

/** The mark one line up or down from `from`, at its place along the line or the line's last. */
function byLine(items: readonly HTMLElement[], from: HTMLElement, way: 1 | -1) {
	const lines = linesOf(items);
	const at = lines.findIndex((line) => line.includes(from));
	const place = lines[at]?.indexOf(from) ?? 0;
	const line = lines[at + way];
	return line?.[Math.min(place, line.length - 1)];
}

/** Where a key moves focus from a mark: undefined for a key that does not move it, or at an end. */
export function nextItem(items: readonly HTMLElement[], from: HTMLElement, key: string) {
	const at = items.indexOf(from);
	if (at === -1) return undefined;
	switch (key) {
		case "ArrowRight":
			return items[at + 1];
		case "ArrowLeft":
			return items[at - 1];
		case "ArrowDown":
			return byLine(items, from, 1);
		case "ArrowUp":
			return byLine(items, from, -1);
		case "Home":
			return items[0];
		case "End":
			return items.at(-1);
		default:
			return undefined;
	}
}

/**
 * A tile's marks as one tab stop. It keeps exactly one mark reachable by Tab (the one last
 * focused, else the first), as marks come and go: a sort, more rows, a new answer.
 */
export function Roving({ children, className }: { children: ReactNode; className?: string }) {
	const root = useRef<HTMLDivElement>(null);
	const active = useRef<HTMLElement | null>(null);
	const settle = useCallback(() => {
		const group = root.current;
		if (group === null) return;
		const items = itemsOf(group);
		if (active.current === null || !items.includes(active.current)) active.current = items[0] ?? null;
		for (const item of items) {
			const stop = item === active.current ? 0 : -1;
			if (item.tabIndex !== stop) item.tabIndex = stop;
		}
	}, []);
	useEffect(() => {
		settle();
		const group = root.current;
		if (group === null) return;
		const watch = new MutationObserver(settle);
		watch.observe(group, { childList: true, subtree: true });
		return () => {
			watch.disconnect();
		};
	}, [settle]);
	const onFocus = (event: FocusEvent<HTMLDivElement>) => {
		if (!(event.target instanceof HTMLElement) || !event.target.hasAttribute(ROVING)) return;
		active.current = event.target;
		settle();
	};
	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		// A mark's own keys (Enter opens it) and a group inside that moves its own focus come first.
		const group = root.current;
		if (event.defaultPrevented || group === null || !(event.target instanceof HTMLElement)) return;
		const next = nextItem(itemsOf(group), event.target, event.key);
		if (next === undefined) return;
		event.preventDefault();
		next.focus();
	};
	return (
		<div ref={root} className={className} data-roving-group="" onFocus={onFocus} onKeyDown={onKeyDown}>
			{children}
		</div>
	);
}
