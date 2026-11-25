import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";

const useLayout = typeof document === "undefined" ? useEffect : useLayoutEffect;

/** The buttons of a row that came to rest on a line under its first: the first of them, if any. */
function firstWrapped(row: HTMLElement | null) {
	const items = [...(row?.children ?? [])].filter((el) => el instanceof HTMLElement);
	const top = items[0]?.offsetTop ?? 0;
	return items.findIndex((el) => el.offsetTop > top);
}

/** Tells when an element's width changes, and not when only its height does. */
function useWidthChange(within: RefObject<HTMLElement | null>, changed: () => void) {
	const latest = useRef(changed);
	latest.current = changed;
	useEffect(() => {
		const el = within.current;
		if (el === null || typeof ResizeObserver === "undefined") return;
		let width = el.getBoundingClientRect().width;
		const seen = new ResizeObserver(() => {
			const now = el.getBoundingClientRect().width;
			if (now === width) return;
			width = now;
			latest.current();
		});
		seen.observe(el);
		return () => {
			seen.disconnect();
		};
	}, [within]);
}

/**
 * How many of a row of buttons fit on one line, so the rest can be offered another way (a
 * menu at the row's end) and none is left alone on a second line. The row is drawn with
 * every button, measured before it is painted, and drawn again with those that fit; a change
 * in the room it has (`within`'s width) counts them again. `undefined` while all of them fit.
 * Where nothing is laid out (a test's page, a server) every button fits.
 */
export function useFit<Row extends HTMLElement, Within extends HTMLElement>() {
	const row = useRef<Row>(null);
	const within = useRef<Within>(null);
	const [fit, setFit] = useState<number>();
	useLayout(() => {
		const wrapped = firstWrapped(row.current);
		if (wrapped > 0) setFit(wrapped);
	});
	useWidthChange(within, () => {
		setFit(undefined);
	});
	return { row, within, fit };
}
