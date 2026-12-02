import type { TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, type TileDrill, type TileRendererProps } from "@derive-to/dashboards-react";
import { act } from "@testing-library/react";
import type { ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { vi } from "vitest";

// React runs effects and events synchronously inside act() in a test.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const receipt = {
	queryHash: "0",
	provider: "builtin",
	trust: "builtin" as const,
	sources: ["task"],
	answeredBy: "base",
	cache: "off" as const,
	calendar: { timezone: "UTC", weekStart: 1 as const, fiscalYearStartMonth: 1 },
	dataThrough: "2026-11-11T00:00:00Z",
	computedAt: "2026-11-11T00:00:00Z",
	consistency: "snapshot" as const,
	durationMs: 1,
	rowsReturned: 3,
	filter: { all: [] },
	coverage: { applied: [], dropped: [] },
	warnings: [],
};

/** Tasks by month, the last month still running: what a dashboard's revenue tile draws on the 11th. */
export const monthly: TileAnswer = {
	widgetId: "w",
	columns: [
		{
			id: "d1",
			role: "time",
			label: "Month",
			type: "time",
			member: "task.created",
			grain: "month",
		},
		{ id: "m1", role: "measure", label: "Tasks", type: "int" },
	],
	rows: [
		["2026-09-01", 30],
		["2026-10-01", 34],
		["2026-11-01", 9],
	],
	time: {
		grain: "month",
		buckets: [
			{ label: "2026-09-01", from: "2026-09-01T00:00:00Z", to: "2026-10-01T00:00:00Z" },
			{ label: "2026-10-01", from: "2026-10-01T00:00:00Z", to: "2026-11-01T00:00:00Z" },
			{
				label: "2026-11-01",
				from: "2026-11-01T00:00:00Z",
				to: "2026-12-01T00:00:00Z",
				partial: "end",
			},
		],
	},
	status: "complete",
	receipt,
	drill: { execution: "e", answer: "a" },
};

/** Tasks by status and priority: a segmented bar, Other on top, a total not drawn. */
export const segmented: TileAnswer = {
	widgetId: "w",
	columns: [
		{ id: "d1", role: "dimension", label: "Status", type: "string", member: "task.status" },
		{ id: "d2", role: "dimension", label: "Priority", type: "string", member: "task.priority" },
		{ id: "m1", role: "measure", label: "Tasks", type: "int" },
	],
	rows: [
		["open", "high", 2],
		["open", { mark: "other" }, 1],
		["done", "high", 4],
		[{ mark: "all" }, { mark: "all" }, 7],
	],
	status: "complete",
	receipt,
	drill: { execution: "e", answer: "a" },
};

/** A drill that records what opens, with a mark for every row named as the kit names it. */
export function recordingDrill(): TileDrill & { opened: unknown[] } {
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
			"aria-label": `row ${JSON.stringify(row)}`,
			"data-drill": "",
			"data-roving": "",
			onClick: () => {
				opened.push([row, entry]);
			},
			onKeyDown: () => {
				// Not pressed here.
			},
		}),
	};
}

/**
 * A tile drawn in a box of a real size: Recharts draws nothing in a box of none, which is what
 * happy-dom gives every element.
 */
export function draw(
	Tile: ComponentType<TileRendererProps>,
	props: Pick<TileRendererProps, "answer"> & Partial<TileRendererProps>,
) {
	// A legend is a line high, not the whole box, or it would leave the plot no room.
	const box = vi
		.spyOn(HTMLElement.prototype, "getBoundingClientRect")
		.mockImplementation(function boxOf(this: HTMLElement) {
			const legend = this.classList.contains("recharts-legend-wrapper");
			return DOMRect.fromRect({ x: 0, y: 0, width: 480, height: legend ? 20 : 240 });
		});
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	act(() => {
		root.render(
			<Tile widget={{ kind: "bar", title: "Tasks", queries: {} }} messages={ENGLISH} {...props} />,
		);
	});
	return {
		host,
		done: () => {
			act(() => {
				root.unmount();
			});
			host.remove();
			box.mockRestore();
		},
	};
}

/** A tap of a finger, or a mouse's click, on an element, as a browser sends it. */
export function press(target: Element, pointerType: "touch" | "mouse") {
	act(() => {
		target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType }));
		target.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType }));
		target.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
	});
}
