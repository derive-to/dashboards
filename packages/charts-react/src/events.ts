import type { Hover, Scene } from "@derive-to/dashboards-charts";
import { type FocusEvent, type KeyboardEvent, useState } from "react";
import { stepHover, stepValue } from "./keys";
import { type Callbacks, chosenOf, opens } from "./opens";
import { type Boxed, usePointer } from "./pointer";
import { type Told, useStop } from "./useStop";

// How a chart answers a pointer and the keyboard. A pointer lights the stop nearest it when
// that stop has a value, and selects the item nearest it (`pointer.ts`: a mouse by its click, a
// finger by a tap on the value it lit). A key lights the next stop along, a gap too: a reader
// moving through a chart hears that a stop has no value (`liveText`). With the keyboard, the
// arrow keys across the way the stops run choose among a stop's items (`stepItem`), so every
// item a click can select the keyboard can reach, and Enter or Space selects it when it opens. An
// item that says what its stop is (a swarm point's group) is read with the stop and chosen by
// neither. A gap has nothing to open, and neither has a value the caller says does not open
// (`opens.ts`).

const isSelect = (key: string) => key === "Enter" || key === " ";

type Stopped = ReturnType<typeof useStop>;

/** Where a key moves: to another stop, else to another item of the chosen stop; nowhere for none. */
function moveOf(key: string, hover: Hover, was: Told, chosen: ReturnType<typeof chosenOf>) {
	const next = stepHover(key, hover, was?.index);
	if (next !== undefined) return { stop: next };
	const item =
		chosen === undefined
			? undefined
			: stepValue(key, hover.snap, { stop: chosen.stop, item: chosen.place });
	return item === undefined ? undefined : { item };
}

/** Select a whole series with Shift+Enter or the chosen point with Enter or Space. */
function selectKey(
	event: KeyboardEvent<HTMLDivElement>,
	scene: Scene | undefined,
	callbacks: Callbacks,
	chosen: ReturnType<typeof chosenOf>,
) {
	if (!chosen || !isSelect(event.key)) return false;
	if (event.shiftKey && event.key === "Enter" && callbacks.onSeriesSelect) {
		const key = chosen.item.key;
		if (scene?.nodes.some((node) => node.part === "end-label" && node.key === key) === true)
			callbacks.onSeriesSelect(key);
	} else if (opens(callbacks, chosen.stop, chosen.item)) {
		callbacks.onSelect?.(chosen.stop, chosen.item);
	} else return false;
	event.preventDefault();
	return true;
}

/**
 * What a key does: clear, select the chosen item, step to another stop, or choose another item.
 * Enter or Space on a lit stop with nothing to open (a gap) says so, rather than nothing.
 */
function keyHandler(
	scene: Scene | undefined,
	callbacks: Callbacks,
	at: Stopped,
	onNothing: (index: number) => void,
) {
	return (event: KeyboardEvent<HTMLDivElement>) => {
		const hover = scene?.hover;
		if (hover === undefined) return;
		if (event.key === "Escape") {
			at.clear();
			return;
		}
		const was = at.current();
		const chosen = chosenOf(hover.stops, was);
		if (selectKey(event, scene, callbacks, chosen)) return;
		if (isSelect(event.key) && was !== undefined && callbacks.onSelect !== undefined) {
			event.preventDefault();
			onNothing(was.index);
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
	// The stop where Enter last found nothing to open, said until another stop is lit.
	const [nothingAt, setNothingAt] = useState<number>();
	const onKeyDown = keyHandler(scene, callbacks, stopped, setNothingAt);
	// Focus that leaves the chart clears what is lit. Focus that moves within it does not: a
	// finger on the tooltip's own way in takes focus from the chart, and clearing then took the
	// tooltip away under the finger, before its tap was a click.
	const onBlur = (event: FocusEvent<HTMLDivElement>) => {
		if (!event.currentTarget.contains(event.relatedTarget)) stopped.clear();
	};
	return {
		lit: stopped.lit,
		stop: stopped.stop,
		nothing: nothingAt !== undefined && nothingAt === stopped.lit?.index,
		handlers: { ...pointer, onKeyDown, onBlur },
	};
}
