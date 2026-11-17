import type { HoverStop, Scene } from "@derive-to/dashboards-charts";
import { useRef, useState } from "react";

// Which hover stop is lit, and what lit it. A pointer and the keyboard light the same stops; only
// a stop the keyboard lit is read out, so moving a mouse over a chart does not talk.

export type Lit = { index: number; via: "pointer" | "key" };

/** The stop a chart has lit, how to light one and how to clear it. */
export function useStop(scene: Scene | undefined, onHover?: (stop: HoverStop | undefined) => void) {
	const [lit, setLit] = useState<Lit | undefined>();
	// The last stop told to `onHover`, so a pointer moving within one stop tells it once.
	const told = useRef<number | undefined>(undefined);
	const tell = (index?: number) => {
		if (told.current === index) return;
		told.current = index;
		onHover?.(index === undefined ? undefined : scene?.hover?.stops[index]);
	};
	const light = (index: number, via: Lit["via"]) => {
		tell(index);
		setLit((was) => (was?.index === index && was.via === via ? was : { index, via }));
	};
	const clear = () => {
		tell();
		setLit(undefined);
	};
	// A scene drawn again at another size may have fewer stops: a lit place past them is none.
	const stop = lit === undefined ? undefined : scene?.hover?.stops[lit.index];
	// The place lit last, read when a key moves on: keys pressed faster than a render step from it.
	const current = () => told.current;
	return { lit: stop === undefined ? undefined : lit, stop, light, clear, current };
}
