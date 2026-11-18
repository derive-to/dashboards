import type { Hover, HoverStop, Scene } from "@derive-to/dashboards-charts";
import type { KeyboardEvent } from "react";
import { stepItem, stepStop } from "./keys";
import { type Callbacks, opens, valued } from "./opens";
import { type Boxed, usePointer } from "./pointer";
import { type Told, useStop } from "./useStop";

// How a chart answers a pointer and the keyboard. A pointer lights the stop nearest it when
// that stop has a value, and selects the item nearest it (`pointer.ts`: a mouse by its click, a
// finger by a tap on the value it lit). A key lights the next stop along, a gap too: a reader
// moving through a chart hears that a stop has no value (`liveText`). With the keyboard, the
// arrow keys across the way the stops run choose among a stop's items (`stepItem`), so every
// item a click can select the keyboard can reach, and Enter or Space selects it when it opens. A
// gap has nothing to open, and neither has a value the caller says does not open (`opens.ts`).

const isSelect = (key: string) => key === "Enter" || key === " ";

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
	const next = stepStop(key, hover.snap, {
		index: was?.index,
		count: hover.stops.length,
		across: hover.matrix?.rowMajor === true ? hover.matrix.columns.length : undefined,
	});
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
	stage: Boxed<HTMLElement>,
) {
	const stopped = useStop(scene, callbacks.onHover);
	const pointer = usePointer({ scene, callbacks, stage, stopped });
	const onKeyDown = keyHandler(scene, callbacks, stopped);
	return {
		lit: stopped.lit,
		stop: stopped.stop,
		handlers: { ...pointer, onKeyDown, onBlur: stopped.clear },
	};
}
