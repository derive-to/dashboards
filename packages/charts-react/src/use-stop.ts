import type { HoverStop, Scene } from "@derive-to/dashboards-charts";
import { useEffect, useRef, useState } from "react";

// Which hover stop is lit, and what lit it. A pointer and the keyboard light the same stops; only
// a stop the keyboard lit is read out, so moving a mouse over a chart does not talk. A lit stop
// belongs to the scene it was lit on: a chart drawn again (a new size, new data) has nothing lit.

/** A pointer's place on the scene, in the scene's pixels. */
export type At = { x: number; y: number };

export type Lit = { index: number; via: "pointer" | "key"; at?: At | undefined };

/** A lit stop with the scene it was lit on. */
type Held = Lit & { scene: Scene | undefined };

const same = (a: Held | undefined, b: Held) =>
	a !== undefined &&
	a.scene === b.scene &&
	a.index === b.index &&
	a.via === b.via &&
	a.at?.x === b.at?.x &&
	a.at?.y === b.at?.y;

type Told = { index: number; scene: Scene | undefined } | undefined;

/** Whether `onHover` was last told this place on this scene, or nothing when nothing is lit. */
const toldOf = (was: Told, index: number | undefined, scene: Scene | undefined) =>
	was === undefined ? index === undefined : was.index === index && was.scene === scene;

/** The stop a chart has lit, how to light one and how to clear it. */
export function useStop(scene: Scene | undefined, onHover?: (stop: HoverStop | undefined) => void) {
	const [held, setHeld] = useState<Held | undefined>();
	// The last stop told to `onHover`, so a pointer moving within one stop tells it once.
	const told = useRef<Told>(undefined);
	const tell = (index?: number) => {
		if (toldOf(told.current, index, scene)) return;
		told.current = index === undefined ? undefined : { index, scene };
		onHover?.(index === undefined ? undefined : scene?.hover?.stops[index]);
	};
	// A scene drawn again lights nothing, and a linked chart is told its stop is gone.
	useEffect(() => {
		const was = told.current;
		if (was === undefined || was.scene === scene) return;
		told.current = undefined;
		setHeld(undefined);
		// oxlint-disable-next-line unicorn/no-useless-undefined -- `onHover` is told undefined when nothing is lit
		onHover?.(undefined);
	}, [scene, onHover]);
	const light = (index: number, via: Lit["via"], at?: At) => {
		tell(index);
		const next = { index, via, at, scene };
		setHeld((was) => (same(was, next) ? was : next));
	};
	const clear = () => {
		tell();
		setHeld(undefined);
	};
	const lit = held?.scene === scene ? held : undefined;
	const stop = lit === undefined ? undefined : scene?.hover?.stops[lit.index];
	// The place lit last on this scene, read when a key moves on: keys pressed faster than a render step from it.
	const current = () => {
		const was = told.current;
		return was?.scene === scene ? was?.index : undefined;
	};
	return { lit: stop === undefined ? undefined : lit, stop, light, clear, current };
}
