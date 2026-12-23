import type { TileLine, TilesRequest } from "@derive-to/dashboards-core";
import { afterEach, describe, expect, it } from "vitest";
import type { DashboardsClient } from "../src/client";
import { firstVisibleTiles } from "../src/tile-priority";
import { createTileQueue } from "../src/tile-queue";
import { createTileStore } from "../src/tile-store";
import { receipt } from "./fake";

// The streams of a board that defers the tiles below the screen (`deferTiles`): the first screen
// is asked for at once, a small stream and the rest beside it; the tiles below wait for those to
// end, and go a few at a time.

afterEach(() => {
	document.body.replaceChildren();
});

/** A board of tiles, each 100 px tall, in a window 800 px tall: eight are on screen. */
function boardOf(ids: readonly string[], scrolled: { by: number }) {
	const page = document.documentElement;
	Object.defineProperty(page, "clientWidth", { value: 1000, configurable: true });
	Object.defineProperty(page, "clientHeight", { value: 800, configurable: true });
	// This DOM computes no style of its own: say that nothing round the board clips it.
	for (const around of [page, document.body])
		Object.assign(around.style, { overflowX: "visible", overflowY: "visible" });
	const root = document.createElement("div");
	const grid = document.createElement("div");
	grid.className = "dd-grid";
	for (const [index, id] of ids.entries()) {
		const cell = document.createElement("div");
		cell.className = "dd-cell";
		cell.dataset["widget"] = id;
		cell.getBoundingClientRect = () => new DOMRect(0, index * 100 - scrolled.by, 100, 100);
		grid.append(cell);
	}
	root.append(grid);
	document.body.append(root);
	return root;
}

type Asked = {
	tiles: string[];
	signal: AbortSignal | undefined;
	answer: (id: string) => void;
	end: () => void;
};

/** One stream a test answers tile by tile, and ends. */
function streamOf(tiles: string[], signal: AbortSignal | undefined) {
	const feed = new TransformStream<TileLine, TileLine>();
	const lines = feed.writable.getWriter();
	const push = (line: TileLine) => {
		void lines.write(line);
	};
	const asked: Asked = {
		tiles,
		signal,
		answer: (id) => {
			const result = { widgetId: id, columns: [], rows: [], status: "complete" as const, receipt };
			push({ i: tiles.indexOf(id), ok: true, result });
		},
		end: () => {
			push({ done: true });
		},
	};
	const read = () => feed.readable.values();
	return { asked, read };
}

const ids = (count: number) => Array.from({ length: count }, (_, i) => `t${String(i + 1)}`);

function setup(tiles: readonly string[], defer = true) {
	const asked: Asked[] = [];
	const store = createTileStore(() => {
		// The test reads what is asked, not what is drawn.
	});
	const client = {
		tiles: (body: TilesRequest, signal?: AbortSignal) => {
			const stream = streamOf(
				body.tiles.map((t) => t.widgetId),
				signal,
			);
			asked.push(stream.asked);
			return stream.read();
		},
	} as unknown as DashboardsClient;
	const queue = createTileQueue(store, () => client);
	const scrolled = { by: 0 };
	const board = boardOf(tiles, scrolled);
	const at: { linkedWidget?: string } = {};
	return {
		asked,
		board,
		update: (month = "may") => {
			queue.update({
				keys: new Map(tiles.map((id) => [id, `${month}:${id}`])),
				body: { dashboardId: "d", picks: { month: { op: "equals", values: [month] } } },
				priority: () => ({ root: { current: board }, defer, ...at }),
			});
		},
		scrollBy: (by: number) => {
			scrolled.by = by;
			queue.rank();
		},
		openDrill: (id: string) => {
			at.linkedWidget = id;
			queue.rank();
		},
	};
}

/** What each stream since the first `from` asked for. */
const streams = (asked: readonly Asked[], from = 0) => asked.slice(from).map((s) => s.tiles);
const finish = (streamed: readonly Asked[]) => {
	for (const stream of streamed) {
		for (const id of stream.tiles) stream.answer(id);
		stream.end();
	}
};
const settle = () =>
	new Promise<void>((resolve) => {
		setTimeout(resolve, 0);
	});

describe("a board that defers the tiles below the screen", () => {
	const SCREEN = [
		["t1", "t2", "t3", "t4"],
		["t5", "t6", "t7", "t8"],
	];

	it("asks for the whole first screen at once, and says beforehand which tiles go first", () => {
		const { asked, update, board } = setup(ids(12));
		expect(firstVisibleTiles(board, ids(12))).toEqual(SCREEN[0]);
		update();
		expect(streams(asked)).toEqual(SCREEN);
	});

	it("holds the tiles below until the screen's streams end, then asks three at a time", async () => {
		const { asked, update } = setup(ids(16));
		update();
		for (const stream of asked) for (const id of stream.tiles) stream.answer(id);
		await settle();
		expect(streams(asked)).toEqual(SCREEN);
		for (const stream of asked.slice(0, 2)) stream.end();
		await settle();
		expect(streams(asked, 2)).toEqual([["t9", "t10", "t11"]]);
	});

	it("keeps a tile being read ahead when a scroll shows it, and asks for the rest at once", async () => {
		const { asked, update, scrollBy } = setup(ids(16));
		update();
		finish(asked.slice(0, 2));
		await settle();
		scrollBy(800);
		// Stopping the read-ahead would not stop its scans on the server: it finishes, and is used.
		expect(asked[2]?.signal?.aborted).toBe(false);
		expect(streams(asked, 2)).toEqual([
			["t9", "t10", "t11"],
			["t12", "t13", "t14", "t15", "t16"],
		]);
	});

	it("starts no read-ahead while a drill is open, and lets a running one finish", async () => {
		const { asked, update, openDrill } = setup(ids(16));
		update();
		finish(asked.slice(0, 2));
		await settle();
		openDrill("t1");
		expect(asked[2]?.signal?.aborted).toBe(false);
		finish(asked.slice(2));
		await settle();
		expect(asked).toHaveLength(3);
	});

	it("asks at once for a tile a scroll brings on screen", () => {
		const { asked, update, scrollBy } = setup(ids(12));
		update();
		scrollBy(400);
		expect(streams(asked, 2)).toEqual([["t9", "t10", "t11", "t12"]]);
	});

	it("opens another view with the small stream again", async () => {
		const { asked, update } = setup(ids(6));
		update();
		finish(asked.slice(0, 2));
		await settle();
		update("june");
		expect(streams(asked, 2)).toEqual([SCREEN[0], ["t5", "t6"]]);
	});
});

describe("a board that defers nothing", () => {
	it("asks for the tiles on screen in one stream, and the rest beside it once it answers", async () => {
		const { asked, update } = setup(ids(12), false);
		update();
		expect(streams(asked)).toEqual([ids(8)]);
		asked[0]?.answer("t1");
		await settle();
		expect(streams(asked, 1)).toEqual([["t9", "t10", "t11", "t12"]]);
	});
});
