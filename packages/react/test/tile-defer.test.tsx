import type { TileLine, TilesRequest } from "@derive-to/dashboards-core";
import { afterEach, describe, expect, it } from "vitest";
import type { DashboardsClient } from "../src/client";
import { createTileQueue } from "../src/tile-queue";
import { createTileStore } from "../src/tile-store";
import { receipt } from "./fake";

// The one stream of a board, where the server reads a request in two parts: the tiles on screen
// first, then the rest. A person who jumps down the board has what they jumped to read next.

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
	/** The tiles of its second part. */
	after: string[];
	signal: AbortSignal | undefined;
	answer: (id: string) => void;
	end: () => void;
};

/** One stream a test answers tile by tile, and ends. */
function streamOf(first: string[], after: string[], signal: AbortSignal | undefined) {
	const tiles = [...first, ...after];
	const feed = new TransformStream<TileLine, TileLine>();
	const lines = feed.writable.getWriter();
	const push = (line: TileLine) => {
		void lines.write(line);
	};
	const asked: Asked = {
		tiles: first,
		after,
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

function setup(tiles: readonly string[], inTwoParts = true) {
	const asked: Asked[] = [];
	const store = createTileStore(() => {
		// The test reads what is asked, not what is drawn.
	});
	const client = {
		tiles: (body: TilesRequest, signal?: AbortSignal) => {
			const stream = streamOf(
				body.tiles.map((t) => t.widgetId),
				(body.after ?? []).map((t) => t.widgetId),
				signal,
			);
			asked.push(stream.asked);
			return stream.read();
		},
	} as unknown as DashboardsClient;
	const queue = createTileQueue(store, () => client);
	const scrolled = { by: 0 };
	const board = boardOf(tiles, scrolled);
	return {
		asked,
		board,
		update: (month = "may") => {
			queue.update({
				keys: new Map(tiles.map((id) => [id, `${month}:${id}`])),
				body: { dashboardId: "d", picks: { month: { op: "equals", values: [month] } } },
				inTwoParts,
				priority: () => ({ root: { current: board } }),
			});
		},
		scrollBy: (by: number) => {
			scrolled.by = by;
			queue.rank();
		},
	};
}

const settle = () =>
	new Promise<void>((resolve) => {
		setTimeout(resolve, 0);
	});

const from = (first: number, last: number) => ids(last).slice(first - 1);

describe("a board's one stream", () => {
	it("asks for the tiles on screen, then the rest, in one request", () => {
		const { asked, update } = setup(ids(16));
		update();
		expect(asked).toMatchObject([{ tiles: ids(8), after: from(9, 16) }]);
	});

	it("is kept by a scroll to tiles it reads next, and by one back", async () => {
		const { asked, update, scrollBy } = setup(ids(30));
		update();
		for (const id of ids(8)) asked[0]?.answer(id);
		await settle();
		scrollBy(300);
		scrollBy(0);
		expect(asked).toHaveLength(1);
		expect(asked[0]?.signal?.aborted).toBe(false);
	});

	it("ends where a person jumps past what it reads next, and one for what is left starts there", async () => {
		const { asked, update, scrollBy } = setup(ids(30));
		update();
		for (const id of ids(9)) asked[0]?.answer(id);
		await settle();
		scrollBy(2000);
		expect(asked[0]?.signal?.aborted).toBe(true);
		expect(asked).toMatchObject([
			{},
			{ tiles: from(21, 28), after: [...from(10, 20), ...from(29, 30)] },
		]);
		// The jump is made: looking on, no further one is.
		scrollBy(2000);
		expect(asked).toHaveLength(2);
	});

	it("holds fifty tiles at most, and the next is asked for once it ends", async () => {
		const { asked, update } = setup(ids(60));
		update();
		expect(asked).toMatchObject([{ tiles: ids(8), after: from(9, 50) }]);
		for (const id of ids(50)) asked[0]?.answer(id);
		asked[0]?.end();
		await settle();
		expect(asked).toMatchObject([{}, { tiles: [], after: from(51, 60) }]);
	});

	it("opens another view with the tiles on screen again", async () => {
		const { asked, update } = setup(ids(12));
		update();
		update("june");
		await settle();
		expect(asked[0]?.signal?.aborted).toBe(true);
		expect(asked).toMatchObject([{}, { tiles: ids(8), after: from(9, 12) }]);
	});
});

describe("a board whose server reads no second part", () => {
	it("asks for the tiles on screen in one stream, and the rest beside it once it answers", async () => {
		const { asked, update } = setup(ids(12), false);
		update();
		expect(asked).toMatchObject([{ tiles: ids(8), after: [] }]);
		asked[0]?.answer("t1");
		await settle();
		expect(asked).toMatchObject([{}, { tiles: from(9, 12), after: [] }]);
	});
});
