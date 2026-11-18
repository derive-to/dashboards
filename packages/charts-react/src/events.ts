import {
	type Hover,
	type HoverItem,
	type HoverStop,
	nearestItem,
	nearestStop,
	type Scene,
} from "@derive-to/dashboards-charts";
import type { KeyboardEvent, MouseEvent, RefObject } from "react";
import type { ChartProps } from "./Chart";
import { stepItem, stepStop } from "./keys";
import { type At, type Lit, type Told, useStop } from "./useStop";

// How a chart answers a pointer and the keyboard. A pointer lights the stop nearest it by the
// charts package's rule (`nearestStop`) when that stop has a value; a stop with none (a gap)
// lights nothing under a pointer. A key lights the next stop along, a gap too: a reader moving
// through a chart hears that a stop has no value (`liveText`). What is selected is an item of a
// stop, one value. A pointer means the item nearest it, among all of the stop's items: a click
// selects that item when it opens and does nothing when it does not, never passing it for
// another; the hint and the pointer cursor speak for that same item. With the keyboard, the
// arrow keys across the way the stops run choose among a stop's items (`stepItem`), so every
// item a click can select the keyboard can reach, and Enter or Space selects it when it opens. A
// gap has nothing to open, and neither has a value the caller says does not open.

/** What a chart's caller is told and asked of a value: the chart's own props for it, each there or not. */
export type Callbacks = {
	[K in "onSelect" | "selectable" | "onHover" | "spoken"]?: ChartProps[K] | undefined;
};

/** Whether selecting a value does something: there is `onSelect`, and the value opens. */
const opens = (callbacks: Callbacks, stop: HoverStop, item: HoverItem) =>
	callbacks.onSelect !== undefined && (callbacks.selectable?.(stop, item) ?? true);

/** Whether some value of the scene opens: what the chart is marked drillable and described by. */
export const opensAny = (callbacks: Callbacks, scene: Scene | undefined) =>
	callbacks.onSelect !== undefined &&
	(scene?.hover?.stops ?? []).some((stop) =>
		stop.items.some((item) => opens(callbacks, stop, item)),
	);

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

/**
 * Where a pointer is on the scene, in the scene's own pixels. It is read against the stage that
 * holds the picture, not the chart's box: the box's padding and border are not the scene's.
 */
function pointerAt(event: MouseEvent<HTMLElement>, scene: Scene, stage: HTMLElement | null): At {
	const box = (stage ?? event.currentTarget).getBoundingClientRect();
	const scale = box.width > 0 ? scene.width / box.width : 1;
	return { x: (event.clientX - box.left) * scale, y: (event.clientY - box.top) * scale };
}

const isSelect = (key: string) => key === "Enter" || key === " ";

/** A stop with a value to open, with its place; undefined for none or a gap. */
const valued = (stops: readonly HoverStop[], index: number | undefined) => {
	const found = index === undefined ? undefined : stops[index];
	return index === undefined || found === undefined || found.items.length === 0
		? undefined
		: { index, stop: found };
};

type Stopped = ReturnType<typeof useStop>;

/** The stop the keyboard is on, when it has a value, with the item chosen in it. */
function chosenOf(stops: readonly HoverStop[], was: Told) {
	if (was === undefined) return;
	const found = valued(stops, was.index);
	const item = found?.stop.items[was.item];
	return found === undefined || item === undefined
		? undefined
		: { stop: found.stop, item, place: was.item, count: found.stop.items.length };
}

/** Where a key moves: to another stop, else to another item of the chosen stop; nowhere for none. */
function moveOf(key: string, hover: Hover, was: Told, chosen: ReturnType<typeof chosenOf>) {
	const next = stepStop(key, hover.snap, { index: was?.index, count: hover.stops.length });
	if (next !== undefined) return { stop: next };
	const item =
		chosen === undefined
			? undefined
			: stepItem(key, hover.snap, { index: chosen.place, count: chosen.count });
	return item === undefined ? undefined : { item };
}

/** What a key does: clear, select the chosen item, step to another stop, or choose another item. */
function keyHandler(scene: Scene | undefined, callbacks: Callbacks, at: Stopped) {
	return (event: KeyboardEvent<HTMLDivElement>) => {
		const hover = scene?.hover;
		if (hover === undefined) return;
		if (event.key === "Escape") {
			at.clear();
			return;
		}
		const was = at.current();
		const chosen = chosenOf(hover.stops, was);
		if (isSelect(event.key) && chosen !== undefined && opens(callbacks, chosen.stop, chosen.item)) {
			event.preventDefault();
			callbacks.onSelect?.(chosen.stop, chosen.item);
			return;
		}
		const move = moveOf(event.key, hover, was, chosen);
		if (move === undefined) return;
		event.preventDefault();
		if ("stop" in move) at.light(move.stop, "key");
		else at.choose(move.item);
	};
}

/** The lit stop and chosen item, and the handlers that light, clear and select them. */
export function useChartEvents(
	scene: Scene | undefined,
	callbacks: Callbacks,
	stage: RefObject<HTMLElement | null>,
) {
	const stopped = useStop(scene, callbacks.onHover);
	const { lit, stop, light, clear } = stopped;
	const hover = scene?.hover;
	/** The stop under a pointer with a value there, its place, the pointer's place, the item nearest it. */
	const under = (event: MouseEvent<HTMLElement>) => {
		if (scene === undefined || hover === undefined) return;
		const at = pointerAt(event, scene, stage.current);
		const near = nearestStop(hover, at.x, at.y);
		const found = near === undefined ? undefined : valued(hover.stops, hover.stops.indexOf(near));
		const item = found === undefined ? undefined : nearestItem(found.stop.items, at);
		return found === undefined || item === undefined ? undefined : { ...found, at, item };
	};
	const onPointerMove = (event: MouseEvent<HTMLDivElement>) => {
		const found = under(event);
		// A stop with no value there (a gap) lights nothing. Only bars beside a tooltip follow the pointer.
		if (found === undefined) clear();
		else
			light(found.index, "pointer", {
				at: hover?.snap === "y" ? found.at : undefined,
				item: found.stop.items.indexOf(found.item),
			});
	};
	const onClick = (event: MouseEvent<HTMLDivElement>) => {
		const found = under(event);
		if (found !== undefined && opens(callbacks, found.stop, found.item))
			callbacks.onSelect?.(found.stop, found.item);
	};
	const onKeyDown = keyHandler(scene, callbacks, stopped);
	return {
		lit,
		stop,
		handlers: { onPointerMove, onPointerLeave: clear, onClick, onKeyDown, onBlur: clear },
	};
}
