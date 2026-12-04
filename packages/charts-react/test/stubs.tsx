import type { TileAnswer } from "@derive-to/dashboards-core";
import { drillFrom, type TileDrill } from "@derive-to/dashboards-react";

// Stand-ins for what a test page does not have: a drill to open rows with, and a box that
// says its size, since the test page lays nothing out.

/**
 * A drill that records what it is asked to open. Its marks are named by `named`: by default
 * "row" and the row's place.
 */
export function fakeDrill(
	named: (row: unknown) => string = (row) => `row ${JSON.stringify(row)}`,
): TileDrill & { opened: unknown[] } {
	const opened: unknown[] = [];
	return {
		opened,
		open: (row, entry) => {
			opened.push([row, entry]);
		},
		openAll: () => {
			opened.push("all");
		},
		items: () => {
			// No items here.
		},
		props: (row, entry) => ({
			role: "button",
			tabIndex: -1,
			"aria-label": named(row),
			"data-drill": "",
			"data-roving": "",
			onClick: () => {
				opened.push([row, entry]);
			},
			onKeyDown: () => {
				opened.push([row, entry]);
			},
		}),
	};
}

const ORIGIN = { kind: "dashboard", dashboardId: "d", widgetId: "w", picks: {} } as const;

/**
 * A drill over an answer that opens a row only where the dashboards' drill would: not a row the
 * server sealed closed. The dashboards make theirs with `tileDrill`, which they do not export;
 * this asks the same rule it does (`drillFrom`, which is undefined for a closed row).
 */
export function sealedDrill(answer: TileAnswer): TileDrill & { opened: unknown[] } {
	const drill = fakeDrill();
	return {
		...drill,
		props: (row, entry) =>
			typeof row === "number" && drillFrom(ORIGIN, answer.drill, { row }) !== undefined
				? drill.props(row, entry)
				: undefined,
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
