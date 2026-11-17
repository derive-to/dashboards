import type { ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, type TileDrill, type TileRendererProps } from "@derive-to/dashboards-react";

// Answers written by hand, as a server sends them, for the tests of the tiles and of the way
// from an answer to the charts' data.

const receipt = {
	queryHash: "0",
	provider: "builtin",
	trust: "builtin" as const,
	sources: ["task"],
	answeredBy: "base",
	cache: "off" as const,
	calendar: { timezone: "UTC", weekStart: 1 as const, fiscalYearStartMonth: 1 },
	dataThrough: "2026-11-18T00:00:00Z",
	computedAt: "2026-11-18T00:00:00Z",
	consistency: "snapshot" as const,
	durationMs: 1,
	rowsReturned: 1,
	filter: { all: [] },
	coverage: { applied: [], dropped: [] },
	warnings: [],
};

const WEEK: ResultColumn = {
	id: "t",
	role: "time",
	label: "Week",
	type: "time",
	grain: "week",
	member: "task.createdAt",
};
const STATUS: ResultColumn = {
	id: "d1",
	role: "dimension",
	label: "Status",
	type: "string",
	member: "task.status",
};
const TASKS: ResultColumn = { id: "m1", role: "measure", label: "Tasks", type: "int" };

/** Two weeks, the second still running, its instants to the microsecond as a server sends them. */
const time = {
	grain: "week" as const,
	buckets: [
		{ label: "2026-11-09", from: "2026-11-09T00:00:00.000000Z", to: "2026-11-16T00:00:00.000000Z" },
		{
			label: "2026-11-16",
			from: "2026-11-16T00:00:00.000000Z",
			to: "2026-11-23T00:00:00.000000Z",
			partial: "end" as const,
		},
	],
};

const answer = (columns: ResultColumn[], rows: TileAnswer["rows"], more = {}): TileAnswer => ({
	widgetId: "w",
	columns,
	rows,
	status: "complete",
	receipt,
	drill: { execution: "e", answer: "a" },
	...more,
});

/** Tasks per week, one series. */
export const weekly = answer(
	[WEEK, TASKS],
	[
		["2026-11-09", 12],
		["2026-11-16", 5],
	],
	{ time },
);

/** Tasks per week by status, the statuses past the limit folded into Other. */
export const weeklyByStatus = answer(
	[WEEK, STATUS, TASKS],
	[
		["2026-11-09", "open", 7],
		["2026-11-09", { mark: "other" }, 2],
		["2026-11-16", "open", 3],
		["2026-11-16", { mark: "other" }, 1],
	],
	{ time },
);

/** Tasks by status: Other the largest, one status with no value. */
export const byStatus = answer(
	[STATUS, TASKS],
	[
		["open", 4],
		["done", 9],
		["blocked", null],
		[{ mark: "other" }, 20],
		[{ mark: "all" }, 33],
	],
);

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

/** A tile's props for an answer. */
export const tileProps = (of: TileAnswer, kind: "line" | "bar", drill?: TileDrill) =>
	({
		answer: of,
		widget: { kind, title: "Tasks", queries: {} },
		messages: ENGLISH,
		locale: "en-US",
		...(drill === undefined ? {} : { drill }),
	}) satisfies TileRendererProps;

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
