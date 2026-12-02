import {
	type HoverItem,
	type HoverStop,
	nearestItem,
	nearestStop,
	type Scene,
} from "@derive-to/dashboards-charts";
import { type MouseEvent, type PointerEvent, useEffect, useRef } from "react";
import { type Callbacks, chosenOf, opens, valued } from "./opens";
import type { At, useStop } from "./useStop";

// How a chart answers a pointer. A pointer means the stop nearest it by the charts package's
// rule (`nearestStop`) when that stop has a value, and of its items the one nearest
// (`nearestItem`); a stop with none (a gap) lights nothing. A mouse lights as it moves, clears
// when it leaves, and its click selects the item under it when it opens, never passing it for
// another.
//
// A finger has no hover, so a tap has to do for both. The first tap on a value lights it, with
// its tooltip; a tap on the value already lit opens it. A finger dragged along the plot lights
// each stop it passes (the stage keeps a sideways drag from the page, `touch-action`), and
// lifting it leaves the last one lit: a finger lifted is not a pointer that left. What a finger
// lit is cleared by a touch outside the chart, or when the browser takes the drag to scroll.

/** What a ref holds, by its shape: the name React gives a ref's type differs between its versions. */
export type Boxed<T> = { readonly current: T | null };

type Stopped = ReturnType<typeof useStop>;

/** The value under a pointer: its stop and the stop's place, the pointer's place, the item nearest it. */
type Found = { index: number; stop: HoverStop; at: At; item: HoverItem; place: number };

/**
 * Where a pointer is on the scene, in the scene's own pixels. It is read against the stage that
 * holds the picture, not the chart's box: the box's padding and border are not the scene's.
 */
function pointerAt(event: MouseEvent<HTMLElement>, scene: Scene, stage: HTMLElement | null): At {
	const svg = stage?.querySelector(".dd-chart-picture > svg")?.getBoundingClientRect();
	// While a resize settles the stage can already be wider or narrower than the last picture.
	const box =
		svg !== undefined && svg.width > 0
			? svg
			: (stage ?? event.currentTarget).getBoundingClientRect();
	const scale = box.width > 0 ? scene.width / box.width : 1;
	return { x: (event.clientX - box.left) * scale, y: (event.clientY - box.top) * scale };
}

const endLabel = (target: EventTarget) =>
	target instanceof Element ? target.closest<SVGElement>('[data-part="end-label"]') : null;

/** The value under a pointer; none over a stop with no value, or on a scene with no stops. */
function under(
	event: MouseEvent<HTMLElement>,
	scene: Scene | undefined,
	stage: HTMLElement | null,
	seriesLabels: boolean,
): Found | undefined {
	const hover = scene?.hover;
	if (scene === undefined || hover === undefined) return;
	// Direct labels identify a series across the period. Snapping them to one bucket opens the wrong rows.
	if (seriesLabels && endLabel(event.target)) return;
	const at = pointerAt(event, scene, stage);
	const near = nearestStop(hover, at.x, at.y);
	const found = near === undefined ? undefined : valued(hover.stops, hover.stops.indexOf(near));
	const item = found === undefined ? undefined : nearestItem(found.stop.items, at);
	return found === undefined || item === undefined
		? undefined
		: { ...found, at, item, place: found.stop.items.indexOf(item) };
}

/** A touch that lands outside the chart's box clears what a finger lit in it. */
function useTouchAway(lit: boolean, stage: Boxed<HTMLElement>, clear: () => void) {
	const latest = useRef(clear);
	useEffect(() => {
		latest.current = clear;
	});
	useEffect(() => {
		const page = stage.current?.ownerDocument;
		if (!lit || page === undefined) return;
		const away = (event: Event) => {
			const box = stage.current?.parentElement;
			if (!(event.target instanceof Node) || box?.contains(event.target) !== true) latest.current();
		};
		page.addEventListener("pointerdown", away);
		return () => {
			page.removeEventListener("pointerdown", away);
		};
	}, [lit, stage]);
}

/** What a chart's pointer handlers work on: the scene, its callbacks, its stage, and what is lit. */
type PointerOf = {
	scene: Scene | undefined;
	callbacks: Callbacks;
	stage: Boxed<HTMLElement>;
	stopped: Stopped;
};

/**
 * Whether an event is on the tooltip's own way in: a finger's "Open details", which opens what
 * is lit wherever the tooltip floats, and is no place on the chart to light.
 */
const onWayIn = (event: { target: EventTarget }) =>
	event.target instanceof Element && event.target.closest("[data-tip-open]") !== null;

function selectEnd(target: EventTarget, scene: Scene | undefined, callbacks: Callbacks) {
	if (!callbacks.onSeriesSelect) return false;
	const end = endLabel(target);
	if (!end) return false;
	const labels = end.ownerSVGElement?.querySelectorAll('[data-part="end-label"]');
	const at = labels === undefined ? -1 : Array.from(labels).indexOf(end);
	const key = end.dataset.key ?? scene?.nodes.filter((node) => node.part === "end-label")[at]?.key;
	if (key === undefined) return false;
	callbacks.onSeriesSelect(key);
	return true;
}

/** The handlers that light, clear and select by a mouse or a finger. */
export function usePointer({ scene, callbacks, stage, stopped }: PointerOf) {
	// The touch that is down or was last lifted, and whether it moved the light. A click is that
	// touch's when no other pointer went down since.
	const touch = useRef<{ moved: boolean } | undefined>(undefined);
	useTouchAway(stopped.lit?.via === "touch", stage, stopped.clear);
	const find = (event: MouseEvent<HTMLElement>) =>
		under(event, scene, stage.current, callbacks.onSeriesSelect !== undefined);
	const isLit = (found: Found | undefined) => {
		const was = stopped.current();
		return found !== undefined && was?.index === found.index && was.item === found.place;
	};
	const show = (found: Found | undefined, via: "pointer" | "touch") => {
		// A stop with no value there (a gap) lights nothing. Only a ranked bar's tooltip follows
		// the pointer, along its row and a whole pixel at a time: no other move draws anything.
		if (found === undefined) stopped.clear();
		else
			stopped.light(found.index, via, {
				at: scene?.hover?.snap === "y" ? { x: Math.round(found.at.x) } : undefined,
				item: found.place,
			});
	};
	const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
		touch.current = event.pointerType === "touch" ? { moved: false } : undefined;
	};
	const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
		if (onWayIn(event)) return;
		const found = find(event);
		const finger = event.pointerType === "touch";
		if (finger && touch.current !== undefined && !isLit(found)) touch.current.moved = true;
		show(found, finger ? "touch" : "pointer");
	};
	const onPointerLeave = (event: PointerEvent<HTMLDivElement>) => {
		if (event.pointerType !== "touch") stopped.clear();
	};
	const onPointerCancel = () => {
		touch.current = undefined;
		stopped.clear();
	};
	const openLit = () => {
		const chosen = chosenOf(scene?.hover?.stops ?? [], stopped.current());
		if (chosen !== undefined && opens(callbacks, chosen.stop, chosen.item))
			callbacks.onSelect?.(chosen.stop, chosen.item);
	};
	const onClick = (event: MouseEvent<HTMLDivElement>) => {
		if (selectEnd(event.target, scene, callbacks)) {
			touch.current = undefined;
			return;
		}
		if (onWayIn(event)) {
			touch.current = undefined;
			openLit();
			return;
		}
		const found = find(event);
		const tapped = touch.current;
		touch.current = undefined;
		// A tap on a value that was not lit before it lights it; the next tap on it opens it.
		if (tapped !== undefined && (tapped.moved || !isLit(found))) show(found, "touch");
		else if (found !== undefined && opens(callbacks, found.stop, found.item))
			callbacks.onSelect?.(found.stop, found.item);
	};
	return { onPointerDown, onPointerMove, onPointerLeave, onPointerCancel, onClick };
}
