import { canonical, type Widget } from "@derive-to/dashboards-core";
import { useCallback, useMemo, useRef } from "react";

/**
 * A function with one identity for the life of the component that always runs the latest one
 * it was given, so a memoized child that takes it does not draw again because a parent did.
 */
export function useStable<A extends unknown[], R>(run: (...args: A) => R): (...args: A) => R {
	const latest = useRef(run);
	latest.current = run;
	return useCallback((...args: A) => latest.current(...args), []);
}

type Kept = { texts: ReadonlyMap<string, string>; widgets: Readonly<Record<string, Widget>> };

/**
 * The document's widgets, each the same object as last time while its content is the same.
 * Every draft answer is a new document, so without this each edit would draw every tile again.
 */
export function useSameWidgets(widgets: Readonly<Record<string, Widget>>) {
	const kept = useRef<Kept>({ texts: new Map(), widgets: {} });
	return useMemo(() => {
		const before = kept.current;
		const texts = new Map<string, string>();
		const out: Record<string, Widget> = {};
		for (const [id, widget] of Object.entries(widgets)) {
			const text = canonical(widget);
			texts.set(id, text);
			const old = before.widgets[id];
			out[id] = old !== undefined && before.texts.get(id) === text ? old : widget;
		}
		kept.current = { texts, widgets: out };
		return out;
	}, [widgets]);
}
