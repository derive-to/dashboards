import type { HoverStop, Scene } from "@derive-to/dashboards-charts";
import { useEffect, useRef, useState } from "react";

// Which hover stop is lit, which of its items is chosen, and what lit it. A mouse, a finger and
// the keyboard light the same stops; only a stop the keyboard lit is read out, so moving a mouse
// over a chart does not talk. A lit stop belongs to the scene it was lit on: a chart drawn
// again (a new size, new data) has nothing lit. Lighting what is already lit does nothing at
// all, so a pointer moving within one stop does not draw the chart again.

/** A pointer's place on the scene, in the scene's pixels. */
export type At = { x: number; y: number };

/** How far along a ranked bar's row a pointer is, in whole pixels of the scene: its tooltip follows it. */
export type Along = { x: number };

/**
 * A lit stop: its place, what lit it (a mouse is "pointer", a finger "touch"), how far along
 * its row the pointer is, the item chosen in it (by a pointer the one nearest it; by a key the
 * first, until a key across the way the stops run moves it), and what the last key moved, the
 * stop or the item.
 */
export type Lit = {
	index: number;
	via: "pointer" | "touch" | "key";
	at?: Along | undefined;
	item: number;
	moved: "stop" | "item";
};

/** A lit stop with the scene it was lit on. */
type Held = Lit & { scene: Scene | undefined };

const same = (a: Held | undefined, b: Held) =>
	a !== undefined &&
	a.scene === b.scene &&
	a.index === b.index &&
	a.via === b.via &&
	a.item === b.item &&
	a.moved === b.moved &&
	a.at?.x === b.at?.x;

/** The stop lit last, the item chosen in it, and the scene it was lit on; undefined for none. */
export type Told = { index: number; item: number; scene: Scene | undefined } | undefined;

/** Whether `onHover` was last told this place on this scene, or nothing when nothing is lit. */
const toldOf = (was: Told, index: number | undefined, scene: Scene | undefined) =>
	was === undefined ? index === undefined : was.index === index && was.scene === scene;

/** The stop a chart has lit, how to light one, choose an item in it and clear it. */
export function useStop(scene: Scene | undefined, onHover?: (stop: HoverStop | undefined) => void) {
	const [held, setHeld] = useState<Held | undefined>();
	// What is lit, as last asked for. A pointer moving within one stop asks for the same again,
	// which tells no one and draws nothing; a key pressed faster than a render steps from it.
	const last = useRef<Held | undefined>(undefined);
	const tell = (index?: number) => {
		if (toldOf(last.current, index, scene)) return;
		onHover?.(index === undefined ? undefined : scene?.hover?.stops[index]);
	};
	// A scene drawn again lights nothing, and a linked chart is told its stop is gone.
	useEffect(() => {
		const was = last.current;
		if (was === undefined || was.scene === scene) return;
		last.current = undefined;
		setHeld(undefined);
		// oxlint-disable-next-line unicorn/no-useless-undefined -- `onHover` is told undefined when nothing is lit
		onHover?.(undefined);
	}, [scene, onHover]);
	const hold = (next: Held) => {
		if (same(last.current, next)) return;
		last.current = next;
		setHeld(next);
	};
	const light = (
		index: number,
		via: Lit["via"],
		near: { at?: Along | undefined; item?: number } = {},
	) => {
		tell(index);
		hold({ index, via, at: near.at, item: near.item ?? 0, moved: "stop", scene });
	};
	const choose = (item: number) => {
		const was = last.current;
		if (was !== undefined && was.scene === scene)
			hold({ index: was.index, via: "key", item, moved: "item", scene });
	};
	const clear = () => {
		tell();
		if (last.current === undefined) return;
		last.current = undefined;
		setHeld(undefined);
	};
	// The stop held is lit only on the scene it was lit on: one render may pass before the effect
	// above lets go of a stop of the scene before.
	const lit = held?.scene === scene ? held : undefined;
	const stop = lit === undefined ? undefined : scene?.hover?.stops[lit.index];
	// The place lit last on this scene, read when a key moves on: keys pressed faster than a render step from it.
	const current = (): Told => {
		const was = last.current;
		return was?.scene === scene ? was : undefined;
	};
	return { lit: stop === undefined ? undefined : lit, stop, light, choose, clear, current };
}
