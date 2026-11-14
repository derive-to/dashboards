import { placeItem } from "./layout";
import type { CommandBody, LayoutItem, Tab } from "./types";

/** Top to bottom, then left to right: the order tiles stack in on a narrow screen. */
export function readingOrder(layout: readonly LayoutItem[]): LayoutItem[] {
	return layout.toSorted((a, b) => a.y - b.y || a.x - b.x);
}

const orderOf = (layout: readonly LayoutItem[]) => readingOrder(layout).map((i) => i.widget);

/** The layout after each place in turn, by the rule a drag follows. */
const placedAll = (layout: readonly LayoutItem[], places: readonly LayoutItem[]) =>
	places.reduce<LayoutItem[]>((current, place) => placeItem(current, place), [...layout]);

/** How many pairs of tiles are in the other order than asked: zero when the order is exactly it. */
function misplaced(order: readonly string[], wanted: readonly string[]): number {
	const turn = new Map(wanted.map((w, i) => [w, i]));
	const turns = order.map((w) => turn.get(w) ?? 0);
	let pairs = 0;
	for (const [i, a] of turns.entries()) for (const b of turns.slice(i + 1)) if (a > b) pairs += 1;
	return pairs;
}

/**
 * The moves that pass a tile over its neighbour in reading order, `by` one place up (-1) or
 * down (1), and change nothing else about the order: the first of a few ways to do it, by
 * the rule a drag follows, whose result stacks exactly so. None at an end. Where no single
 * way gives exactly that order (tiles of other sizes beside them on a row), the nearest one.
 */
export function stepMoves(layout: readonly LayoutItem[], widget: string, by: -1 | 1): LayoutItem[] {
	const order = readingOrder(layout);
	const at = order.findIndex((i) => i.widget === widget);
	const upper = order[by < 0 ? at - 1 : at];
	const lower = order[by < 0 ? at : at + 1];
	if (at < 0 || upper === undefined || lower === undefined) return [];
	const wanted = orderOf(layout).map((w) =>
		w === upper.widget ? lower.widget : w === lower.widget ? upper.widget : w,
	);
	const to = (item: LayoutItem, place: LayoutItem) => ({ ...item, x: place.x, y: place.y });
	const at2 = (item: LayoutItem, x: number, y: number) => ({ ...item, x: Math.max(0, x), y });
	const ways: LayoutItem[][] = [
		[to(lower, upper)],
		[to(upper, lower)],
		[to(lower, upper), to(upper, lower)],
		[to(upper, lower), to(lower, upper)],
		// Beside each other on one row: the upper tile just after the lower, or the lower just before.
		[at2(upper, lower.x + lower.w, lower.y)],
		[at2(lower, upper.x - lower.w, upper.y)],
		// Or each on a row of its own, in the new order.
		[at2(upper, upper.x, lower.y + lower.h)],
		[at2(lower, lower.x, upper.y), at2(upper, upper.x, upper.y + lower.h)],
	];
	// Of the ways where the two trade turns, the one whose stacked order is nearest the one
	// asked for: exactly it, where a way gives it.
	const scored = ways.flatMap((moves) => {
		const after = orderOf(placedAll(layout, moves));
		const passes = after.indexOf(lower.widget) < after.indexOf(upper.widget);
		return passes ? [{ moves, off: misplaced(after, wanted) }] : [];
	});
	// Among equally near ways, one that moves the tile the person stepped: the change is
	// theirs, so the change list and the marks credit that tile, not its neighbour.
	const own = (moves: readonly LayoutItem[]) => (moves.some((m) => m.widget === widget) ? 0 : 1);
	const [best] = scored.toSorted((x, y) => x.off - y.off || own(x.moves) - own(y.moves));
	return best?.moves ?? [to(lower, upper)];
}

/** `stepMoves` as the `widget.move` commands of one edit. */
export function stepCommands(
	tab: Tab,
	widget: string,
	by: -1 | 1,
): Extract<CommandBody, { type: "widget.move" }>[] {
	return stepMoves(tab.layout, widget, by).map(({ widget: id, ...at }) => ({
		type: "widget.move",
		id,
		tab: tab.id,
		at,
	}));
}
