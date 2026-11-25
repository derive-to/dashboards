import type { HoverItem, HoverStop, Scene } from "@derive-to/dashboards-charts";
import type { ChartProps } from "./Chart";
import type { Lit, Told } from "./useStop";

// Which values of a chart open something, asked the same way by a pointer, the keyboard, the
// tooltip's hint and what a screen reader hears. What is selected is an item of a stop, one
// value: it opens when the chart has `onSelect` and the caller does not say it is closed. A stop
// with no value (a gap) has nothing to open.

/** What a chart's caller is told and asked of a value: the chart's own props for it, each there or not. */
export type Callbacks = {
	[K in "onSelect" | "selectable" | "onHover" | "spoken"]?: ChartProps[K] | undefined;
};

/** Whether selecting a value does something: there is `onSelect`, and the value opens. */
export const opens = (callbacks: Callbacks, stop: HoverStop, item: HoverItem) =>
	callbacks.onSelect !== undefined && (callbacks.selectable?.(stop, item) ?? true);

/** Whether some value of the scene opens: what the chart is marked drillable and described by. */
export const opensAny = (callbacks: Callbacks, scene: Scene | undefined) =>
	callbacks.onSelect !== undefined &&
	(scene?.hover?.stops ?? []).some((stop) =>
		stop.items.some((item) => opens(callbacks, stop, item)),
	);

/** The stop a chart is on, when it has a value, with the item chosen in it: what Enter, or the tooltip's own way in, selects. */
export function chosenOf(stops: readonly HoverStop[], was: Told) {
	if (was === undefined) return;
	const found = valued(stops, was.index);
	const item = found?.stop.items[was.item];
	return found === undefined || item === undefined
		? undefined
		: { stop: found.stop, item, place: was.item, count: found.stop.items.length };
}

/** The item the lit stop means: the one the keyboard chose, or the one nearest the pointer. */
function chosenItem(lit: Lit | undefined, stop: HoverStop | undefined) {
	return lit === undefined ? undefined : stop?.items[lit.item];
}

/** Whether the lit stop offers something to select: whether the item it means opens. */
export function offers(callbacks: Callbacks, lit: Lit | undefined, stop: HoverStop | undefined) {
	const item = chosenItem(lit, stop);
	return stop !== undefined && item !== undefined && opens(callbacks, stop, item);
}

/** What a screen reader hears for the item the lit stop means, when it opens and has a spoken form. */
export function spokenOf(callbacks: Callbacks, lit: Lit | undefined, stop: HoverStop | undefined) {
	const item = chosenItem(lit, stop);
	return stop === undefined || item === undefined || !offers(callbacks, lit, stop)
		? undefined
		: callbacks.spoken?.(stop, item);
}

/** A stop with a value to open, with its place; undefined for none or a gap. */
export const valued = (stops: readonly HoverStop[], index: number | undefined) => {
	const found = index === undefined ? undefined : stops[index];
	return index === undefined || found === undefined || found.items.length === 0
		? undefined
		: { index, stop: found };
};
