import type {
	Doc,
	StoredQuery,
	TileAnswer,
	TileLine,
	TilesRequest,
} from "@derive-to/dashboards-core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Dashboard, DashboardsProvider, DashboardTile, ENGLISH, withQueries } from "../src/index";
import { tileBatch } from "../src/tile-batch";
import { answersOf } from "../src/tile-queries";
import { type TileSource, useTiles } from "../src/useTiles";
import { doc, fakeClient, receipt } from "./fake";

afterEach(cleanup);
const query: StoredQuery = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "n", measure: "task.count" }],
};
const board: Doc = {
	...doc,
	widgets: {
		...doc.widgets,
		open: {
			kind: "compare",
			title: "Tasks",
			queries: { main: query, other: query, unused: query },
		},
	},
};
const renderers = {
	compare: withQueries(["other"], ({ answer, answers }) => (
		<p>
			{JSON.stringify(answer.rows[0]?.[0])} vs {JSON.stringify(answers.other.rows[0]?.[0])}
		</p>
	)),
};
const answer = (n: number): TileAnswer => ({
	widgetId: "open",
	columns: [{ id: "m1", role: "measure", label: "Tasks", type: "float" }],
	rows: [[n]],
	status: "complete",
	receipt,
});
const ok = (i: number, n: number) => ({ i, ok: true, result: answer(n) }) as const;
const pair = [{ widgetId: "open" }, { widgetId: "open", query: "other" }];
function setup(read: (request: TilesRequest) => AsyncGenerator<TileLine>) {
	const base = fakeClient([]);
	const calls: TilesRequest[] = [];
	const client = {
		...base,
		getDashboard: async (id: string) => ({
			...(await base.getDashboard(id)),
			document: board,
			version: 7,
		}),
		async *tiles(request: TilesRequest) {
			calls.push(request);
			yield* read(request);
		},
	};
	return { client, calls };
}

async function* mixed(request: TilesRequest): AsyncGenerator<TileLine> {
	yield ok(1, 3);
	for await (const line of fakeClient([]).tiles(request)) {
		if ("i" in line && line.i === 1) continue;
		yield "i" in line && line.i === 0 ? ok(0, 8) : line;
	}
}
it("draws a real dashboard from out-of-order lines, even beside ordinary widgets", async () => {
	const { client, calls } = setup(mixed);
	render(
		<DashboardsProvider client={client} renderers={renderers}>
			<Dashboard id="default:acme" />
		</DashboardsProvider>,
	);
	await screen.findByText("8 vs 3");
	expect(calls.flatMap((c) => c.tiles)).toEqual([
		...pair,
		{ widgetId: "byStatus" },
		{ widgetId: "revenue" },
	]);
});

it("ignores main-only preloads and never pairs two refreshes, even when an aborted stream completes late", async () => {
	const held = Promise.withResolvers<void>();
	const { client, calls } = setup(async function* () {
		const turn = calls.length;
		yield ok(0, turn);
		await [Promise.resolve(), held.promise, Promise.resolve()][turn - 1];
		yield ok(1, turn * 2);
		yield { done: true };
	});
	const view = (refreshKey: number) => (
		<DashboardsProvider client={client} renderers={renderers} tiles={{ board: [answer(91)] }}>
			<DashboardTile dashboardId="board" widgetId="open" refreshKey={refreshKey} />
		</DashboardsProvider>
	);
	const mounted = render(view(1));
	await screen.findByText("1 vs 2");
	mounted.rerender(view(2));
	await waitFor(() => {
		expect(calls).toHaveLength(2);
	});
	expect(screen.queryByText("2 vs 2")).toBeNull();
	mounted.rerender(view(3));
	await screen.findByText("3 vs 6");
	await act(async () => {
		held.resolve();
		await held.promise;
	});
	expect(screen.queryByText("3 vs 6")).toBeTruthy();
	expect(calls.map((r) => r.tiles)).toEqual([pair, pair, pair]);
});

function Read({ source }: { source: TileSource }) {
	const tiles = useTiles({
		dashboardId: "board",
		doc: board,
		tab: board.tabs[0],
		picks: { status: { op: "equals", values: ["open"] } },
		source,
	});
	const result = tiles.results.get("open");
	if (result === undefined || "error" in result) return null;
	return <p>{JSON.stringify(answersOf(result)?.["other"]?.rows[0]?.[0])}</p>;
}
it.each([{ draft: true }, { merged: true }, { at: 2 }, { version: 7 }] as const)(
	"keeps picks and document source %o together",
	async (source) => {
		const { client, calls } = setup(async function* (request) {
			yield ok(0, 7);
			yield ok(1, 4);
			yield* fakeClient([]).tiles(request);
		});
		render(
			<DashboardsProvider client={client} renderers={renderers}>
				<Read source={source} />
			</DashboardsProvider>,
		);
		await screen.findByText("4");
		expect(calls[0]).toEqual({
			...source,
			dashboardId: "board",
			picks: { status: { op: "equals", values: ["open"] } },
			tiles: [...pair, { widgetId: "byStatus" }, { widgetId: "revenue" }],
		});
	},
);

it.each([
	{
		companion: { i: 1, ok: false, error: { code: "TILE_UNKNOWN", message: "Missing other" } },
		message: "Missing other",
	},
	{
		companion: { i: 1, ok: true, result: { ...answer(5), unreadable: true } },
		message: ENGLISH.noAccess,
	},
] as const)(
	"blocks a comparison when a companion cannot be read ($message)",
	async ({ companion, message }) => {
		const { client } = setup(async function* () {
			yield await Promise.resolve(companion);
			yield ok(0, 8);
			yield { done: true };
		});
		render(
			<DashboardsProvider client={client} renderers={renderers}>
				<DashboardTile dashboardId="board" widgetId="open" />
			</DashboardsProvider>,
		);
		await screen.findByText(message);
		expect(screen.queryByText(/8 vs/u)).toBeNull();
	},
);

function lineAnswers(line: TileLine | undefined) {
	return line !== undefined && "i" in line && line.ok ? answersOf(line.result) : undefined;
}
it("keeps complete groups within the 50-reference limit and ignores duplicate lines", () => {
	const many = Array.from({ length: 18 }, (_, i) => [String(i), String(i)] as const);
	const groups = new Map(many.map(([id]) => [id, ["b", "c"]]));
	const batch = tileBatch(many, groups);
	expect(batch.tiles).toHaveLength(48);
	expect(tileBatch(many.slice(batch.entries.length), groups).tiles).toHaveLength(6);
	expect(batch.accept(ok(1, 2))).toBeUndefined();
	expect(batch.accept(ok(1, 999))).toBeUndefined();
	expect(batch.accept(ok(0, 1))).toBeUndefined();
	expect(batch.complete()).toBe(false);
	const line = batch.accept(ok(2, 3))?.line;
	expect(lineAnswers(line)).toEqual({ b: answer(2), c: answer(3) });
});
it("rejects ambiguous, empty and oversized declarations before asking the server", () => {
	for (const names of [
		[],
		["main"],
		[" "],
		["a", "a"],
		["x".repeat(101)],
		Array.from({ length: 50 }, (_, i) => String(i)),
	])
		expect(() => withQueries(names, () => null)).toThrow(/quer/u);
});

it("shows missing filter coverage and labels CSV as main only", async () => {
	const { client } = setup(async function* () {
		yield await Promise.resolve(ok(0, 8));
		yield {
			i: 1,
			ok: true,
			result: {
				...answer(3),
				receipt: { ...receipt, coverage: { applied: [], dropped: ["status"] } },
			},
		};
		yield { done: true };
	});
	render(
		<DashboardsProvider client={client} renderers={renderers} csv>
			<DashboardTile dashboardId="board" widgetId="open" />
		</DashboardsProvider>,
	);
	await screen.findByText("8 vs 3");
	expect(screen.getByText(ENGLISH.mainCsv)).toBeTruthy();
	expect(screen.getByText(/not filtered by/iu)).toBeTruthy();
});

it("retries a cut stream as one group and skips browser slices", async () => {
	const responses: TileLine[][] = [
		[ok(1, 123), { done: true }],
		[ok(0, 5), ok(1, 4), { done: true }],
	];
	const { client, calls } = setup(async function* () {
		yield* await Promise.resolve(responses.splice(0, 1).flat());
	});
	const slices = vi.fn<NonNullable<typeof client.slices>>();
	render(
		<DashboardsProvider client={{ ...client, slices }} local renderers={renderers}>
			<DashboardTile dashboardId="board" widgetId="open" />
		</DashboardsProvider>,
	);
	const retry = await screen.findByRole("button", { name: ENGLISH.drillRetry });
	fireEvent.click(retry);
	await screen.findByText("5 vs 4");
	expect(slices).not.toHaveBeenCalled();
	expect(calls.map((r) => r.tiles)).toEqual([pair, pair]);
});

it("retains the distinction between an empty companion and no access", async () => {
	const { client } = setup(async function* () {
		yield await Promise.resolve(ok(0, 8));
		yield { i: 1, ok: true, result: { ...answer(0), rows: [] } };
		yield { done: true };
	});
	const empty = {
		compare: withQueries(["other"], ({ answers }) => <p>{answers.other.rows.length} rows</p>),
	};
	render(
		<DashboardsProvider client={client} renderers={empty}>
			<DashboardTile dashboardId="board" widgetId="open" />
		</DashboardsProvider>,
	);
	expect(await screen.findByText("0 rows")).toBeTruthy();
});
