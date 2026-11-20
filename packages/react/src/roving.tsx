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
const ROVING = "data-roving";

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

/** The mark one line up or down from the one at `at`, at its place along the line or the line's last. */
function byLine(items: readonly HTMLElement[], at: number, way: 1 | -1) {
	const from = items[at];
	const lines = linesOf(items);
	const on = lines.findIndex((line) => from !== undefined && line.includes(from));
	const place = from === undefined ? 0 : (lines[on]?.indexOf(from) ?? 0);
	const line = lines[on + way];
	return line?.[Math.min(place, line.length - 1)];
}

type Move = (items: readonly HTMLElement[], at: number) => HTMLElement | undefined;

/** Where each key moves focus from the mark at `at`: undefined at an end. */
const MOVES: Readonly<Record<string, Move>> = {
	ArrowRight: (items, at) => items[at + 1],
	ArrowLeft: (items, at) => items[at - 1],
	ArrowDown: (items, at) => byLine(items, at, 1),
	ArrowUp: (items, at) => byLine(items, at, -1),
	Home: (items) => items[0],
	End: (items) => items.at(-1),
};

/** Where a key moves focus from a mark: undefined for a key that does not move it, or at an end. */
function nextItem(items: readonly HTMLElement[], from: HTMLElement, key: string) {
	const at = items.indexOf(from);
	const move = Object.hasOwn(MOVES, key) ? MOVES[key] : undefined;
	return at === -1 || move === undefined ? undefined : move(items, at);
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
		if (active.current === null || !items.includes(active.current))
			active.current = items[0] ?? null;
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
		// biome-ignore lint/a11y/noStaticElementInteractions: the keys and focus come from the marks inside, which are buttons; the body itself is never focused.
		<div
			ref={root}
			className={className}
			data-roving-group=""
			onFocus={onFocus}
			onKeyDown={onKeyDown}
		>
			{children}
		</div>
	);
}
