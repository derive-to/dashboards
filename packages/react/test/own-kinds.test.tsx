import {
	type Doc,
	defineKind,
	type StoredQuery,
	type TileAnswer,
	type TileLine,
	type TilesRequest,
} from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
	Dashboard,
	DashboardsProvider,
	type KindView,
	kindView,
	type OwnData,
	type OwnRequest,
} from "../src/index";
import { doc, fakeClient, receipt } from "./fake";

afterEach(cleanup);

// Kinds a host makes of its own, drawn on a dashboard: one query, two of which one may be left
// out, and one that reads rows itself. None is in the library, and none knows of another.

const beds: StoredQuery = {
	kind: "aggregate",
	source: "bed",
	measures: [{ id: "free", measure: "bed.free" }],
	dimensions: [{ id: "ward", member: "bed.ward" }],
};

const wards = defineKind("ward-map", {
	label: "Ward map",
	options: z.object({ low: z.number().default(2) }),
	queries: { beds: "required" },
	start: () => ({ options: {}, size: { w: 6, h: 4 } }),
});
const wardsView = kindView(wards, {
	Tile: ({ data, options }) => (
		<ul>
			{data.beds.rows.length === 0 ? <li>All full</li> : null}
			{data.beds.rows.map((row) => (
				<li key={row.id}>
					<span {...row.mark("free")}>
						{row.text("ward")} {row.text("free")}
						{Number(row.value("free")) < options.low ? " low" : ""}
					</span>
				</li>
			))}
		</ul>
	),
});

const goal = defineKind("goal", {
	label: "Goal",
	options: z.object({}),
	queries: { sales: "required", target: "optional" },
	start: () => ({ options: {}, size: { w: 3, h: 2 } }),
});
const goalView = kindView(goal, {
	Tile: ({ data }) => (
		<p>
			{data.sales.rows[0]?.text("n")} of{" "}
			{data.target.state === "ready" ? data.target.rows[0]?.text("n") : data.target.state}
		</p>
	),
});

const stories = defineKind("stories", {
	label: "Stories",
	options: z.object({ desk: z.string() }),
	queries: {},
	start: () => ({ options: { desk: "city" }, size: { w: 6, h: 4 } }),
});

const count: StoredQuery = {
	kind: "aggregate",
	source: "sale",
	measures: [{ id: "n", measure: "sale.count" }],
};

const board = (widgets: Doc["widgets"]): Doc => ({
	...doc,
	tabs: [
		{
			id: "main",
			title: "Main",
			layout: Object.keys(widgets).map((widget, i) => ({ widget, x: 0, y: i * 4, w: 6, h: 4 })),
		},
	],
	widgets,
});

const answer = (over: Partial<TileAnswer> = {}): TileAnswer => ({
	widgetId: "w",
	columns: [{ id: "m1", role: "measure", label: "Sales", type: "int" }],
	rows: [[5]],
	status: "complete",
	receipt,
	...over,
});

function client(document: Doc, lines: (request: TilesRequest) => TileLine[]) {
	const asked: TilesRequest[] = [];
	const base = fakeClient([]);
	return {
		asked,
		client: {
			...base,
			getDashboard: async (id: string) => ({ ...(await base.getDashboard(id)), document }),
			async *tiles(request: TilesRequest) {
				asked.push(request);
				await Promise.resolve();
				yield* lines(request);
				yield { done: true } as const;
			},
		},
	};
}

const show = (kinds: readonly KindView[], made: ReturnType<typeof client>) =>
	render(
		<DashboardsProvider client={made.client} kinds={kinds} locale="en-US">
			<Dashboard id="b" />
		</DashboardsProvider>,
	);

const wardAnswer = answer({
	columns: [
		{ id: "d1", role: "dimension", label: "Ward", type: "string" },
		{ id: "m1", role: "measure", label: "Free", type: "int" },
	],
	rows: [
		["North", 1],
		["South", 6],
	],
	drill: { execution: "x", answer: "a" },
});
const wardBoard = board({ w: { kind: "ward-map", title: "Wards", queries: { beds } } });

const UPDATING: Record<string, string> = { true: "Updating", false: "Current" };

describe("a host's own kinds", () => {
	it("asks for a query by its own name and gives rows by the query's own ids", async () => {
		const made = client(wardBoard, () => [{ i: 0, ok: true, result: wardAnswer }]);
		show([wardsView], made);
		expect(await screen.findByText("North 1 low")).toBeTruthy();
		expect(screen.getByText("South 6")).toBeTruthy();
		expect(made.asked[0]?.tiles).toEqual([{ widgetId: "w", query: "beds" }]);
	});

	it("draws an answer with no rows itself, under its title", async () => {
		const made = client(wardBoard, () => [{ i: 0, ok: true, result: { ...wardAnswer, rows: [] } }]);
		show([wardsView], made);
		expect(await screen.findByText("All full")).toBeTruthy();
		expect(screen.getByRole("heading", { name: "Wards" })).toBeTruthy();
	});

	it("says a needed query's refusal in the tile's place", async () => {
		const made = client(wardBoard, () => [
			{ i: 0, ok: false, error: { code: "QUERY_INVALID", message: "No such ward." } },
		]);
		show([wardsView], made);
		expect(await screen.findByText("No such ward.")).toBeTruthy();
	});

	it("says which options do not fit, and draws the rest", async () => {
		const bad = board({
			w: { kind: "ward-map", title: "Wards", queries: { beds }, display: { low: "two" } },
			x: { kind: "ward-map", title: "Others", queries: { beds } },
		});
		const made = client(bad, () => [
			{ i: 0, ok: true, result: wardAnswer },
			{ i: 1, ok: true, result: { ...wardAnswer, widgetId: "x" } },
		]);
		show([wardsView], made);
		expect(await screen.findByText(/ward map: its options do not fit/u)).toBeTruthy();
		expect(screen.getByText("North 1 low")).toBeTruthy();
	});

	it("draws without a query it does not need: none stored, refused, or answered", async () => {
		const three = board({
			none: { kind: "goal", title: "None", queries: { sales: count } },
			refused: { kind: "goal", title: "Refused", queries: { sales: count, target: count } },
			both: { kind: "goal", title: "Both", queries: { sales: count, target: count } },
		});
		const made = client(three, () => [
			{ i: 0, ok: true, result: answer({ widgetId: "none" }) },
			{ i: 2, ok: false, error: { code: "QUERY_INVALID", message: "No target." } },
			{ i: 1, ok: true, result: answer({ widgetId: "refused" }) },
			{ i: 3, ok: true, result: answer({ widgetId: "both" }) },
			{ i: 4, ok: true, result: answer({ widgetId: "both", rows: [[9]] }) },
		]);
		show([goalView], made);
		expect(await screen.findByText("5 of none")).toBeTruthy();
		expect(screen.getByText("5 of failed")).toBeTruthy();
		expect(screen.getByText("5 of 9")).toBeTruthy();
	});

	it("draws rows it reads itself, keeps the last while the next load, and drops a late answer", async () => {
		const reads: { request: OwnRequest; give: (data: OwnData) => void }[] = [];
		const open = vi.fn<() => void>();
		const seen = { desks: new Set<string>() };
		const view = kindView(stories, {
			useData: ({ request, options }) => {
				const [data, setData] = useState<OwnData>({ state: "loading" });
				useEffect(() => {
					reads.push({ request, give: setData });
				}, [request]);
				seen.desks.add(options.desk);
				return data;
			},
			Tile: ({ data: { own } }) => (
				<div>
					<button type="button" onClick={() => own.sort?.({ id: "title", way: "descending" })}>
						Sort
					</button>
					<p>{UPDATING[String(own.updating === true)]}</p>
					<p>Order: {String(own.sorted?.way)}</p>
					{own.rows.map((row) => (
						<p key={row.id} {...row.mark()}>
							{row.text("title")}
						</p>
					))}
				</div>
			),
		});
		const rows = (of: OwnRequest | undefined, title: string): OwnData => ({
			state: "ready",
			rows: {
				for: String(of?.key),
				columns: [{ id: "title", label: "Title", type: "text", sortable: true }],
				rows: [{ id: "1", cells: { title }, open }],
			},
		});
		const own = board({
			w: { kind: "stories", title: "Stories", queries: {}, display: { desk: "city" } },
		});
		const made = client(own, () => []);
		show([view], made);
		await waitFor(() => {
			expect(reads).toHaveLength(1);
		});
		// Rows that answer something else are not drawn, even with no others to show.
		reads[0]?.give(rows(undefined, "Stray"));
		expect(screen.queryByText("Stray")).toBeNull();
		reads[0]?.give(rows(reads[0].request, "First"));
		fireEvent.click(await screen.findByRole("button", { name: "First" }));
		expect(open).toHaveBeenCalledTimes(1);
		expect(screen.getByText("Current")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Sort" }));
		await waitFor(() => {
			expect(reads).toHaveLength(2);
		});
		expect(reads[1]?.request.sort).toEqual({ id: "title", way: "descending" });
		// The rows still shown are in the order they came in, not the one asked for since.
		expect(screen.getByText("Order: undefined")).toBeTruthy();
		reads[1]?.give(rows(reads[0]?.request, "Late"));
		expect(await screen.findByText("Updating")).toBeTruthy();
		expect(screen.queryByText("Late")).toBeNull();
		reads[1]?.give(rows(reads[1].request, "Second"));
		expect(await screen.findByText("Second")).toBeTruthy();
		expect(screen.getByText("Order: descending")).toBeTruthy();
		// It asks the server for nothing, and its rows are offered as a file.
		expect(made.asked).toEqual([]);
		expect([...seen.desks]).toEqual(["city"]);
		expect(screen.getByRole("button", { name: /CSV/u })).toBeTruthy();
	});

	it("asks for its rows again for another context, and by its own dates and filters where kept", async () => {
		const asked: OwnRequest[] = [];
		const view = kindView(stories, {
			useData: ({ request }) => {
				asked.push(request);
				return { state: "loading" };
			},
			Tile: () => null,
		});
		const scope = {
			bySource: {},
			dateRange: { last: 7, unit: "day", includeCurrent: true } as const,
		};
		const shown = async (display: Record<string, unknown>, context?: object) => {
			asked.length = 0;
			const own = board({ w: { kind: "stories", title: "S", queries: {}, display } });
			const made = client({ ...own, scope }, () => []);
			const bound = { ...made.client, contextKey: JSON.stringify(context) };
			render(
				<DashboardsProvider
					client={{ ...made.client, withContext: () => bound }}
					kinds={[view]}
					context={context}
				>
					<Dashboard id="b" />
				</DashboardsProvider>,
			);
			await waitFor(() => {
				expect(asked.length).toBeGreaterThan(0);
			});
			cleanup();
			return asked.at(-1);
		};
		const [plain, west, kept] = [
			await shown({ desk: "city" }),
			await shown({ desk: "city" }, { region: "west" }),
			await shown({ desk: "city", keepDateRange: true }),
		];
		expect(plain?.key).not.toBe(west?.key);
		expect(plain?.dateRange).toEqual(scope.dateRange);
		expect([kept?.dateRange, kept?.scope.dateRange]).toEqual([undefined, undefined]);
	});

	it("refuses two views of one kind, and rows of its own beside a query", () => {
		expect(() =>
			render(
				<DashboardsProvider client={fakeClient([])} kinds={[goalView, goalView]}>
					<p />
				</DashboardsProvider>,
			),
		).toThrow('Two views draw the kind "goal".');
		expect(() =>
			// @ts-expect-error a kind that asks for queries reads no rows of its own
			kindView(goal, { Tile: () => null, useData: () => ({ state: "loading" }) }),
		).toThrow(/asks for queries/u);
	});
});
