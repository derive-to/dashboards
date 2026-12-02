type Bounds = { left: number; right: number; top: number; bottom: number };

function viewportOf(root: HTMLElement): Bounds {
	const view = root.ownerDocument.defaultView;
	const bounds = {
		left: 0,
		top: 0,
		right: root.ownerDocument.documentElement.clientWidth,
		bottom: root.ownerDocument.documentElement.clientHeight,
	};
	for (let node = root.parentElement; node !== null; node = node.parentElement) {
		const style = view?.getComputedStyle(node);
		if (style === undefined || (style.overflowX === "visible" && style.overflowY === "visible"))
			continue;
		const box = node.getBoundingClientRect();
		if (style.overflowX !== "visible") {
			bounds.left = Math.max(bounds.left, box.left);
			bounds.right = Math.min(bounds.right, box.right);
		}
		if (style.overflowY !== "visible") {
			bounds.top = Math.max(bounds.top, box.top);
			bounds.bottom = Math.min(bounds.bottom, box.bottom);
		}
	}
	return bounds;
}

const touches = (a: Bounds, b: Bounds) =>
	a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

function addVisibleRanks(
	root: HTMLElement,
	wanted: ReadonlySet<string>,
	rank: Map<string, number>,
) {
	const bounds = viewportOf(root);
	const active = root.ownerDocument.activeElement;
	for (const cell of root.querySelectorAll<HTMLElement>(":scope > .dd-grid > .dd-cell")) {
		const id = cell.dataset["widget"];
		if (id === undefined || !wanted.has(id)) continue;
		if (cell.contains(active)) rank.set(id, 0);
		else if (!rank.has(id) && touches(cell.getBoundingClientRect(), bounds)) rank.set(id, 3);
	}
}

export type TilePriority = {
	root?: { current: HTMLDivElement | null };
	linkedWidget?: string | undefined;
	leadWidget?: string | undefined;
};

/** Order the next stream once. Reading order breaks ties and works without a mounted grid. */
export function prioritizeTiles<T extends readonly [string, string]>(
	entries: readonly T[],
	a: TilePriority,
): readonly T[] {
	const root = a.root?.current;
	const rank = new Map<string, number>();
	if (a.leadWidget !== undefined) rank.set(a.leadWidget, 2);
	if (root !== undefined && root !== null)
		addVisibleRanks(root, new Set(entries.map(([id]) => id)), rank);
	if (a.linkedWidget !== undefined && rank.get(a.linkedWidget) !== 0) rank.set(a.linkedWidget, 1);
	return entries.toSorted(([left], [right]) => (rank.get(left) ?? 4) - (rank.get(right) ?? 4));
}
