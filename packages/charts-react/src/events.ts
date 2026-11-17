import type { HoverStop, Scene } from "@derive-to/dashboards-charts";
import type { KeyboardEvent, MouseEvent } from "react";
import { nearestStop, stepStop } from "./hover";
import { useStop } from "./use-stop";

// How a chart answers a pointer and the keyboard. Both light the same stops: a pointer the one
// nearest it by the scene's snap, a key the next one along. A click, Enter or Space selects.

export type Callbacks = {
	onSelect?: ((stop: HoverStop, index: number) => void) | undefined;
	onHover?: ((stop: HoverStop | undefined) => void) | undefined;
};

/** Where a pointer is on the scene, in the scene's own pixels. */
function pointOf(event: MouseEvent<HTMLElement>, scene: Scene) {
	const box = event.currentTarget.getBoundingClientRect();
	const scale = box.width > 0 ? scene.width / box.width : 1;
	return { x: (event.clientX - box.left) * scale, y: (event.clientY - box.top) * scale };
}

const isSelect = (key: string) => key === "Enter" || key === " ";

/** The lit stop, and the handlers that light, clear and select stops. */
export function useChartEvents(scene: Scene | undefined, callbacks: Callbacks) {
	const { lit, stop, light, clear, current } = useStop(scene, callbacks.onHover);
	const hover = scene?.hover;
	const stops = hover?.stops ?? [];
	/** The stop under a pointer, with its place, or undefined over a chart with none. */
	const under = (event: MouseEvent<HTMLElement>) => {
		const index =
			scene === undefined || hover === undefined
				? undefined
				: nearestStop(hover, pointOf(event, scene));
		const found = index === undefined ? undefined : stops[index];
		return index === undefined || found === undefined ? undefined : { index, stop: found };
	};
	const onPointerMove = (event: MouseEvent<HTMLDivElement>) => {
		const found = under(event);
		// A stop with no value there (a gap) lights nothing.
		if (found === undefined || found.stop.items.length === 0) clear();
		else light(found.index, "pointer");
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
		const chosen = at === undefined ? undefined : stops[at];
		if (isSelect(event.key) && at !== undefined && chosen !== undefined) {
			event.preventDefault();
			callbacks.onSelect?.(chosen, at);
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
