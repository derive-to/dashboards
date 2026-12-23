import { touches, viewportOf } from "./tile-priority";

// The tiles a board that defers those below the screen (`deferTiles`) asks for: the ones on
// screen, then each as a scroll nears it, and, once those have answered, the next few below.

/** The tiles below the screen read ahead at a time. */
const AHEAD_BATCH = 3;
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

/**
 * Admits the tiles on screen now, and each other as a scroll nears it (`onNear`). `onScroll` runs
 * at most once a frame while anything around the board scrolls. Returns what stops it.
 */
export function watchTiles(a: {
	root: HTMLElement;
	keys: ReadonlyMap<string, string>;
	admitted: Set<string>;
	onNear: () => void;
	onScroll: () => void;
}): () => void {
	const { root, keys, admitted } = a;
	const observer = new IntersectionObserver(
		(entries) => {
			const before = admitted.size;
			for (const { isIntersecting, target } of entries) {
				if (!isIntersecting) continue;
				const id = target instanceof HTMLElement ? target.dataset["widget"] : undefined;
				if (id !== undefined) admitted.add(id);
				observer.unobserve(target);
			}
			if (admitted.size !== before) a.onNear();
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
	let frame: number | undefined;
	const onScroll = () => {
		frame ??= requestAnimationFrame(() => {
			frame = undefined;
			a.onScroll();
		});
	};
	// A scroll does not bubble. Captured at the document, it is heard from any container.
	const heard = { passive: true, capture: true };
	root.ownerDocument.addEventListener("scroll", onScroll, heard);
	return () => {
		observer.disconnect();
		root.ownerDocument.removeEventListener("scroll", onScroll, heard);
		if (frame !== undefined) cancelAnimationFrame(frame);
	};
}

/** Admits the next few tiles within two screens below; whether there were any. */
export function admitAhead(
	root: HTMLElement,
	keys: ReadonlyMap<string, string>,
	admitted: Set<string>,
): boolean {
	const { top, bottom } = viewportOf(root);
	const reach = bottom + AHEAD_SCREENS * Math.max(0, bottom - top);
	const next = [...cellsOf(root)]
		.filter((cell) => cell.getBoundingClientRect().top < reach)
		.flatMap((cell) => cell.dataset["widget"] ?? [])
		.filter((id) => keys.has(id) && !admitted.has(id))
		.slice(0, AHEAD_BATCH);
	for (const id of next) admitted.add(id);
	return next.length > 0;
}
