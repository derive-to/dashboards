import type { TileDrill } from "@derive-to/dashboards-react";

// Stand-ins for what a test page does not have: a drill to open rows with, and a box that
// says its size, since the test page lays nothing out.

/** A drill that records what it is asked to open. */
export function fakeDrill(): TileDrill & { opened: unknown[] } {
	const opened: unknown[] = [];
	return {
		opened,
		open: (row, entry) => {
			opened.push([row, entry]);
		},
		openAll: () => {
			opened.push("all");
		},
		props: (row, entry) => ({
			role: "button",
			tabIndex: 0,
			"aria-label": `row ${JSON.stringify(row)}`,
			"data-drill": "",
			onClick: () => {
				opened.push([row, entry]);
			},
			onKeyDown: () => {
				opened.push([row, entry]);
			},
		}),
	};
}

/** A box every observed element is told it has, since the test page lays nothing out. */
export function stubResizeObserver(width: number, height: number) {
	class Fixed {
		readonly #tell: ResizeObserverCallback;
		constructor(tell: ResizeObserverCallback) {
			this.#tell = tell;
		}
		observe(target: Element) {
			// SAFETY: the chart reads only the entry's content box.
			const entry = { target, contentRect: { width, height } } as unknown as ResizeObserverEntry;
			this.#tell([entry], this);
		}
		unobserve() {}
		disconnect() {}
	}
	globalThis.ResizeObserver = Fixed;
}
