import { readingOrder, type Tab } from "@derive-to/dashboards-core";

// Where focus goes when what had it moved, or went with its tile.

/** Focuses the first of `selectors` that matches in a widget's cell, once it is drawn. */
export function focusIn(widget: string, ...selectors: readonly string[]) {
	requestAnimationFrame(() => {
		const cell = document.querySelector(`.dd-cell[data-widget="${CSS.escape(widget)}"]`);
		const found = selectors
			.map((s) => cell?.querySelector(s))
			.find((e): e is HTMLElement => e instanceof HTMLElement);
		found?.focus();
	});
}

/** Focuses the tile after those that left a tab, else the one before, else what adds a tile to it. */
export function focusAfterGone(before: Tab, now: () => Tab) {
	requestAnimationFrame(() => {
		const at = document.activeElement;
		if (at !== null && at !== document.body) return;
		const here = new Set(now().layout.map((item) => item.widget));
		const order = readingOrder(before.layout).map((item) => item.widget);
		const gone = order.findIndex((id) => !here.has(id));
		if (gone === -1) return;
		const next =
			order.slice(gone).find((id) => here.has(id)) ??
			order.slice(0, gone).findLast((id) => here.has(id));
		if (next === undefined) document.querySelector<HTMLElement>("[data-focus-after]")?.focus();
		else focusIn(next, ".dd-tile-edit");
	});
}
