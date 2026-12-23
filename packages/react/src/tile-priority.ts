type Bounds = { left: number; right: number; top: number; bottom: number };

export function viewportOf(root: HTMLElement): Bounds {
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

export const touches = (a: Bounds, b: Bounds) =>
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
	root?: { current: HTMLElement | null };
	linkedWidget?: string | undefined;
	leadWidget?: string | undefined;
	/** Tiles below the screen wait for those on it (the provider's `deferTiles`). */
	defer?: boolean;
};

/** The rank of each tile: focused 0, linked 1, lead 2, on screen 3, the rest 4. */
function ranksOf(entries: readonly (readonly [string, string])[], a: TilePriority) {
	const root = a.root?.current;
	const rank = new Map<string, number>();
	if (a.leadWidget !== undefined) rank.set(a.leadWidget, 2);
	if (root !== undefined && root !== null)
		addVisibleRanks(root, new Set(entries.map(([id]) => id)), rank);
	if (a.linkedWidget !== undefined && rank.get(a.linkedWidget) !== 0) rank.set(a.linkedWidget, 1);
	return rank;
}

/** A tile no rank names: it waits behind the ranked ones. */
const UNRANKED = 4;

/**
 * The tiles of the next stream, at most `most`. Tiles a person is looking at (focused, linked,
 * lead, on screen) go alone while any of them is missing: a server starts a stream's tiles
 * together, so in one stream with the rest they would share its connections and wait for it.
 * Then the rest, in reading order. Never empty while `entries` is not; `looked` says which.
 */
export function nextFlight<T extends readonly [string, string]>(
	entries: readonly T[],
	a: TilePriority,
	most: number,
): { entries: readonly T[]; looked: boolean } {
	const rank = ranksOf(entries, a);
	const ordered = entries.toSorted(
		([left], [right]) => (rank.get(left) ?? UNRANKED) - (rank.get(right) ?? UNRANKED),
	);
	const looked = ordered.filter(([id]) => (rank.get(id) ?? UNRANKED) < UNRANKED);
	return looked.length > 0
		? { entries: looked.slice(0, most), looked: true }
		: { entries: ordered.slice(0, most), looked: false };
}

/** The tiles of the first stream of a board that defers those below the screen. */
export const FIRST_BATCH = 4;

/**
 * The tiles a board that defers those below the screen asks for first, of `ids` in reading
 * order: for a host that starts that stream before the dashboard's document arrives.
 */
export function firstVisibleTiles(root: HTMLElement, ids: readonly string[]): string[] {
	const { entries, looked } = nextFlight(
		ids.map((id) => [id, id] as const),
		{ root: { current: root } },
		FIRST_BATCH,
	);
	return looked ? entries.map(([id]) => id) : [];
}
