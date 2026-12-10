import type { Doc, Picks, StoredQuery, TileResult, TilesRequest } from "@derive-to/dashboards-core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DashboardsError } from "../src/client";
import {
	Dashboard,
	DashboardsProvider,
	ENGLISH,
	ListTile,
	NumberTile,
	type TileRendererProps,
} from "../src/index";
import { type TileSource, useTiles } from "../src/useTiles";
import { doc, receipt } from "./fake";
import { draftClient } from "./fake-draft";

afterEach(cleanup);

const query = (measure: string): StoredQuery => ({
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure }],
});

const withQueries: Doc = {
	...doc,
	widgets: Object.fromEntries(
		Object.entries(doc.widgets).map(([id, w]) => [id, { ...w, queries: { main: query("count") } }]),
	),
};

/** Every tile moved, one renamed, and the dashboard renamed: nothing a tile's answer depends on. */
const moved: Doc = {
	...withQueries,
	meta: { title: "Renamed board" },
	tabs: doc.tabs.map((t) => ({ ...t, layout: t.layout.map((i) => ({ ...i, x: 0, y: i.y + 4 })) })),
	widgets: {
		...withQueries.widgets,
		open: { kind: "number", title: "Renamed", queries: { main: query("count") } },
	},
};

/** One tile's data changed. */
const edited: Doc = {
	...moved,
	widgets: {
		...moved.widgets,
		revenue: { kind: "number", title: "Revenue", queries: { main: query("sum") } },
	},
};

const NO_PICKS: Picks = {};

/** Lets a frame or two pass, so anything that would be asked for or drawn has been. */
const settle = () =>
	act(async () => {
		await new Promise<void>((resolve) => {
			setTimeout(resolve, 40);
		});
	});

/** Draws nothing; reports every answer map it was given, so a test can see what it drew. */
function Probe(props: {
	doc: Doc;
	source: TileSource;
	seen: ReadonlyMap<string, TileResult>[];
	leadWidget?: string;
	linkedWidget?: string;
}) {
	const { results } = useTiles({
		dashboardId: "default:acme",
		doc: props.doc,
		tab: props.doc.tabs[0],
		picks: NO_PICKS,
		source: props.source,
		leadWidget: props.leadWidget,
		linkedWidget: props.linkedWidget,
	});
	props.seen.push(results);
	return null;
}

function heldStream(large: Doc) {
	const { client: base } = draftClient(large);
	const first = Promise.withResolvers<void>();
	const calls: string[][] = [];
	const client = {
		...base,
		async *tiles(request: TilesRequest) {
			calls.push(request.tiles.map((tile) => tile.widgetId));
			if (calls.length === 1) await first.promise;
			yield* base.tiles(request);
		},
	};
	return { first, calls, client };
}

function changingStream() {
	const { client: base } = draftClient(withQueries);
	const held = Promise.withResolvers<void>();
	const calls: string[][] = [];
	const seen: ReadonlyMap<string, TileResult>[] = [];
	const client = {
		...base,
		async *tiles(request: TilesRequest) {
			const first = calls.length === 0;
			calls.push(request.tiles.map((tile) => tile.widgetId));
			for await (const line of base.tiles(request)) {
				if ("done" in line || !line.ok || line.result.widgetId !== "revenue") {
					yield line;
					continue;
				}
				if (first) await held.promise;
				yield { ...line, result: { ...line.result, rows: [[first ? 111 : 222]] } };
			}
		},
	};
	return { held, calls, seen, client };
}

/**
 * A stream whose first request holds one tile's answer until `slow` resolves; a second request
 * fails with `refusal` when one is given.
 */
function slowTileStream(board: Doc, held: string, refusal?: Error) {
	const { client: base } = draftClient(board);
	const slow = Promise.withResolvers<void>();
	const calls: string[][] = [];
	const client = {
		...base,
		async *tiles(request: TilesRequest, signal?: AbortSignal) {
			const first = calls.length === 0;
			calls.push(request.tiles.map((tile) => tile.widgetId));
			if (!first && refusal !== undefined) throw refusal;
			for await (const line of base.tiles(request, signal)) {
				if (first && !("done" in line) && line.ok && line.result.widgetId === held)
					await slow.promise;
				yield line;
			}
		},
	};
	return { slow, calls, client };
}

const revenue = (results: ReadonlyMap<string, TileResult> | undefined) => {
	const tile = results?.get("revenue");
	return tile !== undefined && !("error" in tile) ? tile.rows[0]?.[0] : undefined;
};

/** Ten number tiles, one above the other. */
const tenTiles = (): Doc => {
	const layout = Array.from({ length: 10 }, (_, i) => ({
		widget: `w${String(i)}`,
		x: 0,
		y: i * 2,
		w: 4,
		h: 2,
	}));
	return {
		...doc,
		tabs: [{ id: "main", title: "Overview", layout }],
		widgets: Object.fromEntries(
			layout.map(({ widget }) => [
				widget,
				{ title: widget, kind: "number", queries: { main: query("count") } },
			]),
		),
	};
};

const errorOf = (results: ReadonlyMap<string, TileResult> | undefined, id: string) => {
	const tile = results?.get(id);
	return tile !== undefined && "error" in tile ? tile.error.code : undefined;
};

describe("two tile streams", () => {
	it.each([
		[
			"a refusal",
			new DashboardsError(403, { code: "FORBIDDEN", message: "Not yours." }),
			"FORBIDDEN",
		],
		[
			"a version conflict",
			new DashboardsError(409, { code: "VERSION_CONFLICT", message: "Changed." }),
			"VERSION_CONFLICT",
		],
	])(
		"stop together on %s of the second: no later answer of the first overwrites it",
		async (_, refusal, code) => {
			const board = tenTiles();
			const { slow, calls, client } = slowTileStream(board, "w3", refusal);
			const seen: ReadonlyMap<string, TileResult>[] = [];
			render(
				<DashboardsProvider client={client}>
					<Probe
						doc={board}
						source={{ version: 1 }}
						leadWidget="w3"
						linkedWidget="w5"
						seen={seen}
					/>
				</DashboardsProvider>,
			);
			await expect.poll(() => calls.length).toBe(2);
			await expect.poll(() => errorOf(seen.at(-1), "w9")).toBe(code);
			slow.resolve();
			await settle();
			expect(errorOf(seen.at(-1), "w3")).toBe(code);
			expect(calls).toHaveLength(2);
		},
	);

	it("both stop when the board goes, and nothing more is asked", async () => {
		const board = tenTiles();
		const { slow, calls, client } = slowTileStream(board, "w3");
		const view = render(
			<DashboardsProvider client={client}>
				<Probe doc={board} source={{ version: 1 }} leadWidget="w3" linkedWidget="w5" seen={[]} />
			</DashboardsProvider>,
		);
		await expect.poll(() => calls.length).toBe(2);
		view.unmount();
		slow.resolve();
		await settle();
		expect(calls).toHaveLength(2);
	});
});

describe("tile answers", () => {
	it("finishes a large tab in bounded streams; the current lead goes alone at each start", async () => {
		const layout = Array.from({ length: 101 }, (_, i) => ({
			widget: `w${String(i)}`,
			x: (i % 3) * 4,
			y: Math.floor(i / 3) * 2,
			w: 4,
			h: 2,
		}));
		const large: Doc = {
			...doc,
			tabs: [{ id: "main", title: "Overview", layout }],
			widgets: Object.fromEntries(
				layout.map(({ widget }) => [
					widget,
					{
						title: widget,
						kind: "number",
						queries: { main: query("count") },
					},
				]),
			),
		};
		const { first, calls, client } = heldStream(large);
		const seen: ReadonlyMap<string, TileResult>[] = [];
		const draw = (leadWidget: string) => (
			<DashboardsProvider client={client}>
				<Probe doc={large} source={{ version: 1 }} leadWidget={leadWidget} seen={seen} />
			</DashboardsProvider>
		);
		const view = render(draw("w99"));
		await expect.poll(() => calls.length).toBe(1);
		expect(calls[0]?.[0]).toBe("w99");
		view.rerender(draw("w100"));
		expect(calls).toHaveLength(1);
		first.resolve();
		await expect.poll(() => seen.at(-1)?.size).toBe(101);
		// A tile looked at is asked alone, so it does not wait for the 50 beside it; then the rest.
		expect(calls.slice(0, 2)).toEqual([["w99"], ["w100"]]);
		expect(calls.slice(2).map((batch) => batch.length)).toEqual([50, 49]);
		expect(new Set(calls.flat())).toEqual(new Set(layout.map(({ widget }) => widget)));
	});

	it("starts the tiles off screen once a looked-at tile answers, not after the slowest one", async () => {
		const board = tenTiles();
		const { slow, calls, client } = slowTileStream(board, "w3");
		const seen: ReadonlyMap<string, TileResult>[] = [];
		render(
			<DashboardsProvider client={client}>
				<Probe doc={board} source={{ version: 1 }} leadWidget="w3" linkedWidget="w5" seen={seen} />
			</DashboardsProvider>,
		);
		// The linked tile answers; the lead one is slow. The rest start beside it.
		await expect.poll(() => calls.length).toBe(2);
		expect(calls[0]).toEqual(["w5", "w3"]);
		expect(calls[1]).toHaveLength(8);
		await expect.poll(() => seen.at(-1)?.size).toBe(9);
		slow.resolve();
		await expect.poll(() => seen.at(-1)?.size).toBe(10);
		expect(calls).toHaveLength(2);
	});

	it("keeps useful in-flight answers when one query changes and drops its older row", async () => {
		const { held, calls, seen, client } = changingStream();
		const draw = (document: Doc) => (
			<DashboardsProvider client={client}>
				<Probe doc={document} source={{ draft: true }} seen={seen} />
			</DashboardsProvider>
		);
		const view = render(draw(withQueries));
		await expect.poll(() => seen.at(-1)?.size).toBe(2);
		view.rerender(draw(edited));
		held.resolve();

		await expect.poll(() => revenue(seen.at(-1))).toBe(222);
		expect(seen.map((results) => revenue(results))).not.toContain(111);
		expect(calls).toEqual([["open", "byStatus", "revenue"], ["revenue"]]);
	});

	it("are asked for again only for the tile whose queries changed", async () => {
		const { client, tiles } = draftClient(withQueries);
		const seen: ReadonlyMap<string, TileResult>[] = [];
		const draw = (d: Doc) => (
			<DashboardsProvider client={client}>
				<Probe doc={d} source={{ draft: true }} seen={seen} />
			</DashboardsProvider>
		);
		const view = render(draw(withQueries));
		await expect.poll(() => seen.at(-1)?.size).toBe(3);
		expect(tiles).toHaveLength(1);
		view.rerender(draw(moved));
		await settle();
		expect(tiles).toHaveLength(1);
		view.rerender(draw(edited));
		await expect.poll(() => tiles.length).toBe(2);
		expect(tiles[1]).toMatchObject({ draft: true, tiles: [{ widgetId: "revenue" }] });
	});

	it("are drawn together once a frame, not once a line", async () => {
		const { client } = draftClient(withQueries);
		const seen: ReadonlyMap<string, TileResult>[] = [];
		render(
			<DashboardsProvider client={client}>
				<Probe doc={withQueries} source={undefined} seen={seen} />
			</DashboardsProvider>,
		);
		await expect.poll(() => seen.at(-1)?.size).toBe(3);
		expect(new Set(seen.map((m) => m.size))).toEqual(new Set([0, 3]));
	});

	it("keep every tile and its drawing when another tile is moved or the move undone", async () => {
		const { client, tiles, applied } = draftClient();
		const drawn: string[] = [];
		const number = ({ widget }: TileRendererProps) => {
			drawn.push(widget.title);
			return <span>{widget.title}</span>;
		};
		render(
			<DashboardsProvider client={client} locale="en-US" renderers={{ number }}>
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		const grip = await screen.findByRole("button", { name: "Move Revenue" });
		await expect.poll(() => tiles.at(-1)?.draft).toBe(true);
		// Every draft tile answered: a tile only queued is not busy, so wait for both streams.
		await settle();
		await expect.poll(() => document.querySelector('.dd-tile[aria-busy="true"]')).toBeNull();
		const asked = tiles.length;
		const openDrawn = drawn.filter((t) => t === "Open tasks").length;
		fireEvent.keyDown(grip, { key: "ArrowRight" });
		await expect.poll(() => applied.length).toBe(1);
		const undo = await screen.findByRole("button", { name: "Undo" });
		await expect.poll(() => undo.hasAttribute("disabled")).toBe(false);
		fireEvent.click(undo);
		await expect.poll(() => applied.length).toBe(0);
		await settle();
		expect(tiles).toHaveLength(asked);
		expect(drawn.filter((t) => t === "Open tasks")).toHaveLength(openDrawn);
	});

	it("draw a list: title, subtitle, number and a link per row, without summary rows", () => {
		const links: string[] = [];
		render(
			<ListTile
				messages={ENGLISH}
				locale="en-US"
				link={({ href, children, className }) => {
					links.push(href);
					return (
						<a href={href} className={className}>
							{children}
						</a>
					);
				}}
				widget={{
					kind: "list",
					title: "Most read",
					queries: {
						main: {
							...query("count"),
							dimensions: [
								{ id: "t", member: "task.title" },
								{ id: "a", member: "task.owner" },
								{ id: "s", member: "task.ref" },
							],
						},
					},
					// The query's own entry ids; the answer names them d1.., m1.. as the server runs it.
					display: { title: "t", subtitle: ["a"], avatar: "a", meta: "m1", href: "/a/{s}" },
				}}
				answer={{
					widgetId: "read",
					columns: [
						{ id: "d1", role: "dimension", label: "Title", type: "string" },
						{ id: "d2", role: "dimension", label: "Author", type: "string" },
						{ id: "d3", role: "dimension", label: "Id", type: "string" },
						{ id: "m1", role: "measure", label: "Views", type: "int" },
					],
					rows: [
						["Q4 plan", "Maya Chen", "ab 1", { t: "int", v: "312" }],
						[{ mark: "all" }, { mark: "all" }, { mark: "all" }, { t: "int", v: "312" }],
					],
					status: "complete",
					receipt,
				}}
			/>,
		);
		const row = screen.getByRole("link");
		expect(row.getAttribute("href")).toBe("/a/ab%201");
		expect(row.textContent).toBe("MCQ4 planMaya ChenViews 312");
		expect(links).toEqual(["/a/ab%201"]);
	});

	it("show a share's calc on a number tile, not the measure it divides", () => {
		render(
			<NumberTile
				messages={ENGLISH}
				locale="en-US"
				widget={{ kind: "number", title: "By agents", queries: { main: query("count") } }}
				answer={{
					widgetId: "share",
					columns: [
						{ id: "m_part", role: "measure", label: "Agents", type: "int" },
						{ id: "m_whole", role: "measure", label: "All", type: "int" },
						{ id: "c_share", role: "calc", label: "Share", type: "float", format: "percent" },
					],
					rows: [[{ t: "int", v: "30" }, { t: "int", v: "120" }, 25]],
					status: "complete",
					receipt,
				}}
			/>,
		);
		expect(document.querySelector(".dd-number-value")?.textContent).toBe("25%");
	});
});
