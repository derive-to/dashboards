import type { QueryAnswer, ResultCell, WireQuery } from "@derive-to/dashboards-core";
import type { Ask } from "../src/fill/ask";
import { fillWith } from "../src/fill/fill";

/** An answer of one dimension and one measure, a row per `[name, value]`, read over October. */
export function answerOf(
	rows: readonly (readonly [string, number])[],
	labels: { dimension?: string; measure?: string } = {},
): QueryAnswer {
	return {
		columns: [
			{
				id: "d1",
				role: "dimension",
				label: labels.dimension ?? "Status",
				type: "string",
				member: "task.status",
			},
			{ id: "m1", role: "measure", label: labels.measure ?? "Tasks", type: "int", additive: true },
		],
		rows: rows.map(([name, n]): ResultCell[] => [name, { t: "int", v: String(n) }]),
		status: "complete",
		receipt: {
			queryHash: "h",
			provider: "builtin",
			trust: "builtin",
			sources: ["task"],
			answeredBy: "base",
			cache: "off",
			range: { from: "2026-10-01T00:00:00Z", to: "2026-11-01T00:00:00Z" },
			calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
			dataThrough: "2026-11-01T00:00:00Z",
			computedAt: "2026-11-01T00:00:00Z",
			consistency: "snapshot",
			durationMs: 1,
			rowsReturned: rows.length,
			filter: { all: [{ member: "task.status", op: "in", values: ["open", "done"] }] },
			coverage: { applied: [], dropped: [] },
			warnings: [],
		},
	};
}

type Endpoint = {
	/** The answer to each query, by the query; the same answer for every one by default. */
	answer?: (query: WireQuery) => QueryAnswer;
	/** What `/query/validate` says of each query. */
	issues?: (query: WireQuery) => { code: string; message: string; path: (string | number)[] }[];
	/** What was asked, path by path. */
	asked?: string[];
};

/** A dashboards endpoint of fixed answers, as `dashboards.call` answers. */
export function fakeAsk(endpoint: Endpoint = {}): Ask {
	const answer = endpoint.answer ?? (() => answerOf([["open", 3]]));
	return (path, body) => {
		endpoint.asked?.push(path);
		const { query, queries } = (body ?? {}) as { query?: WireQuery; queries?: WireQuery[] };
		if (path === "/query/validate")
			return Promise.resolve({
				issues: query === undefined ? [] : (endpoint.issues?.(query) ?? []),
			});
		if (path === "/query/batch")
			return Promise.resolve([
				...(queries ?? []).map((q, i) => ({ i, ok: true, result: answer(q) })),
				{ done: true },
			]);
		if (path === "/meta")
			return Promise.resolve({
				sources: [
					{
						name: "task",
						label: "Tasks",
						measures: [{ id: "task.count", label: "Tasks", type: "int" }],
						dimensions: [{ id: "task.status", label: "Status", type: "string" }],
						joins: [],
					},
				],
			});
		return Promise.reject(Object.assign(new Error(`No endpoint ${path}.`), { code: "NOT_FOUND" }));
	};
}

/** The library a test fills with: a fixed version, and a small stand-in for the page script. */
const TEST_LIBRARY = {
	version: () => Promise.resolve("9.9.9"),
	script: () => Promise.resolve("/* the page script */"),
};

const NOW = new Date("2026-11-01T12:00:00Z");

/** `fillPage` with a fake endpoint and the test library, at `NOW`. */
export const fill = (
	html: string,
	ask: Ask = fakeAsk(),
	runtime: "cdn" | "inline" | "none" = "cdn",
) =>
	fillWith(
		html,
		ask,
		{ now: NOW, endpoint: "https://app.example.com/api/dashboards", runtime },
		TEST_LIBRARY,
	);

/** A page filled from an endpoint named another way: what it then says it read from. */
export const fillFrom = (html: string, endpoint: string) =>
	fillWith(html, fakeAsk(), { now: NOW, endpoint }, TEST_LIBRARY);

/** A widget script for a page. */
export const widgetScript = (widget: unknown) =>
	`<script type="application/json" data-dd="widget">${JSON.stringify(widget)}</script>`;

export const BAR = {
	kind: "bar",
	title: "Tasks by status",
	queries: {
		main: {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "n", measure: "task.count" }],
			dimensions: [{ id: "s", member: "task.status" }],
		},
	},
};

export const NUMBER = {
	kind: "number",
	title: "Tasks",
	queries: {
		main: { kind: "aggregate", source: "task", measures: [{ id: "n", measure: "task.count" }] },
	},
};

/** A bar chart whose query is written as a question: no kind, no id anywhere, its filters a list. */
export const WRITTEN = {
	kind: "bar",
	title: "Tasks by status",
	queries: {
		main: {
			source: "task",
			measures: [{ measure: "task.count" }],
			dimensions: [{ member: "task.status" }],
			filters: [{ member: "task.status", op: "set" }],
			order: [{ by: "m1", dir: "desc" }],
		},
	},
};

/** The same chart with everything `WRITTEN` leaves out, as it is read. */
export const WRITTEN_IN_FULL = {
	kind: "bar",
	title: "Tasks by status",
	queries: {
		main: {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [{ id: "d1", member: "task.status" }],
			filters: { id: "f1", all: [{ id: "f2", member: "task.status", op: "set", values: [] }] },
			order: [{ id: "o1", by: "m1", dir: "desc" }],
		},
	},
};

/** A page holding these elements in its body, between paragraphs. */
export const pageOf = (body: string) =>
	`<!doctype html>\n<html lang="en-US">\n<head>\n<meta charset="utf-8">\n<title>T</title>\n</head>\n<body>\n<p>Intro.</p>\n${body}\n<p>End.</p>\n</body>\n</html>\n`;

export const chart = (id: string, widget: unknown = BAR) =>
	`<dd-chart id="${id}">${widgetScript(widget)}\n</dd-chart>`;

export const value = (id: string, widget: unknown = NUMBER) =>
	`<p>We have <dd-value id="${id}">${widgetScript(widget)}</dd-value> tasks.</p>`;
