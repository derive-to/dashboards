import type { HoverStop, Scene } from "@derive-to/dashboards-charts";
import type { KeyboardEvent, MouseEvent, RefObject } from "react";
import { nearestStop, stepStop } from "./hover";
import { type At, useStop } from "./use-stop";

// How a chart answers a pointer and the keyboard. Both light the same stops: a pointer the one
// nearest it by the scene's snap, a key the next one along. A click, Enter or Space selects a
// stop with a value; a gap has nothing to open.

export type Callbacks = {
	onSelect?: ((stop: HoverStop, index: number) => void) | undefined;
	onHover?: ((stop: HoverStop | undefined) => void) | undefined;
};

/**
 * Where a pointer is on the scene, in the scene's own pixels. It is read against the element
 * that holds the picture, not the chart's box: the box's padding and border are not the scene's.
 */
function pointOf(event: MouseEvent<HTMLElement>, scene: Scene, picture: HTMLElement | null): At {
	const box = (picture ?? event.currentTarget).getBoundingClientRect();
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

/** The lit stop, and the handlers that light, clear and select stops. */
export function useChartEvents(
	scene: Scene | undefined,
	callbacks: Callbacks,
	picture: RefObject<HTMLElement | null>,
) {
	const { lit, stop, light, clear, current } = useStop(scene, callbacks.onHover);
	const hover = scene?.hover;
	const stops = hover?.stops ?? [];
	/** The stop under a pointer with a value there, its place, and the pointer's place. */
	const under = (event: MouseEvent<HTMLElement>) => {
		const at = scene === undefined ? undefined : pointOf(event, scene, picture.current);
		const found =
			at === undefined || hover === undefined ? undefined : valued(stops, nearestStop(hover, at));
		return found === undefined || at === undefined ? undefined : { ...found, at };
	};
	const onPointerMove = (event: MouseEvent<HTMLDivElement>) => {
		const found = under(event);
		// A stop with no value there (a gap) lights nothing. Only bars beside a tooltip follow the pointer.
		if (found === undefined) clear();
		else light(found.index, "pointer", hover?.snap === "y" ? found.at : undefined);
	};
	const onClick = (event: MouseEvent<HTMLDivElement>) => {
		const found = under(event);
		if (found !== undefined) callbacks.onSelect?.(found.stop, found.index);
	};
	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (hover === undefined) return;
		if (event.key === "Escape") {
			clear();
			return;
		}
		const at = current();
		const chosen = valued(stops, at);
		if (isSelect(event.key) && chosen !== undefined) {
			event.preventDefault();
			callbacks.onSelect?.(chosen.stop, chosen.index);
			return;
		}
		const next = stepStop(event.key, hover.snap, { index: at, count: stops.length });
		if (next === undefined) return;
		event.preventDefault();
		light(next, "key");
	};
	return {
		lit,
		stop,
		handlers: { onPointerMove, onPointerLeave: clear, onClick, onKeyDown, onBlur: clear },
	};
}
