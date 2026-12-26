import { touches, viewportOf } from "./tile-priority";

// The tiles a board that defers those below the screen (`deferTiles`) asks for: the ones on
// screen and the next few below, then each as a scroll nears it.

/** The screens below the one in sight that are read ahead. */
const AHEAD_SCREENS = 2;
/** How far below the screen a tile is asked for as a scroll nears it. */
const NEAR = "160px 0px";
const SCROLLS = /auto|scroll|overlay/u;

/**
 * The nearest ancestor that scrolls its content down, or none where the window does. An ancestor
 * that only clips sideways computes `overflow-y: auto` too, and grows with its content: rooted
 * there, every tile would be in view.
 */
function scrollRootOf(el: HTMLElement): HTMLElement | null {
	const view = el.ownerDocument.defaultView;
	for (let node = el.parentElement; node !== null; node = node.parentElement) {
		const style = view?.getComputedStyle(node);
		if (
			style !== undefined &&
			SCROLLS.test(style.overflowY) &&
			node.scrollHeight > node.clientHeight + 1
		)
			return node;
	}
	return null;
}

const cellsOf = (root: HTMLElement) =>
	root.querySelectorAll<HTMLElement>(":scope > .dd-grid > .dd-cell");

type Board = {
	root: HTMLElement;
	/** The tab's tiles, and those of them to ask for so far. */
	keys: ReadonlyMap<string, string>;
	admitted: Set<string>;
};

/** Admits the tiles on screen now, and each other as a scroll nears it (`onNear`). Returns what stops it. */
function watchTiles({ root, keys, admitted, onNear }: Board & { onNear: () => void }): () => void {
	const observer = new IntersectionObserver(
		(entries) => {
			const before = admitted.size;
			for (const { isIntersecting, target } of entries) {
				if (!isIntersecting) continue;
				const id = target instanceof HTMLElement ? target.dataset["widget"] : undefined;
				if (id !== undefined) admitted.add(id);
				observer.unobserve(target);
			}
			if (admitted.size !== before) onNear();
		},
		// A container that scrolls clips an observer rooted at the window, whose margin would then
		// never apply. Rooted at the container, the margin reaches the next tiles.
		{ root: scrollRootOf(root), rootMargin: NEAR },
	);
	const bounds = viewportOf(root);
	for (const cell of cellsOf(root)) {
		const id = cell.dataset["widget"];
		if (id === undefined || !keys.has(id)) continue;
		if (touches(cell.getBoundingClientRect(), bounds)) admitted.add(id);
		else observer.observe(cell);
	}
	return () => {
		observer.disconnect();
	};
}

/** How long nothing scrolls before a scroll has come to rest: a page passing by asks for nothing. */
const REST_MS = 120;

/** Runs `onRest` each time a scroll around the board comes to rest. Returns what stops it. */
function whenScrollRests(root: HTMLElement, onRest: () => void): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const onScroll = () => {
		clearTimeout(timer);
		timer = setTimeout(onRest, REST_MS);
	};
	// A scroll does not bubble. Captured at the document, it is heard from any container.
	const heard = { passive: true, capture: true };
	root.ownerDocument.addEventListener("scroll", onScroll, heard);
	return () => {
		root.ownerDocument.removeEventListener("scroll", onScroll, heard);
		clearTimeout(timer);
	};
}

/** Admits the tiles within two screens below. */
function admitAhead({ root, keys, admitted }: Board): void {
	const { top, bottom } = viewportOf(root);
	const reach = bottom + AHEAD_SCREENS * Math.max(0, bottom - top);
	for (const cell of cellsOf(root)) {
		const id = cell.dataset["widget"];
		if (id !== undefined && keys.has(id) && cell.getBoundingClientRect().top < reach)
			admitted.add(id);
	}
}

/**
 * Follows a board as it scrolls: `onRest` runs where a scroll comes to rest. One that defers its
 * tiles admits them as they are neared: those on screen and, where it `readsAhead`, the two
 * screens below, now and at each rest; and each tile a scroll nears on its way. `onMore` runs
 * instead when some were admitted after the start. Returns what stops it.
 */
export function watchBoard(
	board: Board,
	a: { defer: boolean; readsAhead: () => boolean; onMore: () => void; onRest: () => void },
): () => void {
	const { root, admitted } = board;
	if (!a.defer) return whenScrollRests(root, a.onRest);
	const stopNear = watchTiles({ ...board, onNear: a.onMore });
	const ahead = () => {
		if (a.readsAhead()) admitAhead(board);
	};
	ahead();
	const stopRest = whenScrollRests(root, () => {
		const before = admitted.size;
		ahead();
		if (admitted.size === before) a.onRest();
		else a.onMore();
	});
	return () => {
		stopNear();
		stopRest();
	};
}
