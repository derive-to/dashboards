import type { TileAnswer, TileLine, TilesRequest } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { type DashboardsClient, DashboardsError } from "../src/client";
import type { LocalDemand, LocalMismatch, LocalTiles } from "../src/local-tiles";
import { createTileQueue } from "../src/tile-queue";
import { createTileStore } from "../src/tile-store";
import { doc, receipt } from "./fake";

// The tile queue with local answers: the tiles local answers give are drawn, the server is
// asked only for the rest, an update overtaken by a later one draws nothing, and a local pass
// that fails leaves every tile to the server.

const answer = (widgetId: string, v: string): TileAnswer => ({
	widgetId,
	columns: [{ id: "m1", role: "measure", label: "N", type: "int" }],
	rows: [[{ t: "int", v }]],
	status: "complete",
	receipt,
});

/** A client whose tile stream answers each tile asked with "server", recording each request. */
function serverOf(asked: string[][]): DashboardsClient {
	return {
		tiles: async function* (body: TilesRequest): AsyncGenerator<TileLine> {
			await Promise.resolve();
			asked.push(body.tiles.map((t) => t.widgetId));
			for (const [i, t] of body.tiles.entries())
				yield { i, ok: true, result: answer(t.widgetId, "server") };
			yield { done: true };
		},
	} as unknown as DashboardsClient;
}

/** Local answers that answer the tiles named, after a turn, or fail; `checking` only checks them. */
function localOf(
	answers: readonly string[],
	fail = false,
	checking = false,
): LocalTiles & { told: LocalMismatch[] } {
	const told: LocalMismatch[] = [];
	return {
		told,
		checking: () => checking,
		stop: () => {
			// No read of slices to end.
		},
		inspect: () => ({ flight: undefined, held: undefined, fresh: false, refused: undefined }),
		claims: (d: LocalDemand) => new Set(d.missing.filter((w) => answers.includes(w))),
		mismatch: (m: LocalMismatch) => {
			told.push(m);
		},
		answer: async (d: LocalDemand) => {
			await Promise.resolve();
			if (fail) throw new Error("no slices");
			return new Map(
				d.missing.filter((w) => answers.includes(w)).map((w) => [w, answer(w, "local")]),
			);
		},
	};
}

/** A store's draw: the test reads the store itself. */
const drawn = () => {
	// Nothing to draw.
};

const KEYS = new Map([
	["open", "k-open"],
	["byStatus", "k-status"],
]);
const demand = (keys = KEYS) => ({
	keys,
	body: { dashboardId: "d" },
	priority: () => ({}),
	local: { dashboardId: "d", doc, widgets: [...keys.keys()], picks: {}, source: undefined },
});

async function served(local: LocalTiles, keys = KEYS) {
	const asked: string[][] = [];
	const store = createTileStore(drawn);
	const queue = createTileQueue(store, () => serverOf(asked), local);
	queue.update(demand(keys));
	await expect.poll(() => [...keys].every(([w, k]) => store.shown(w, k) !== undefined)).toBe(true);
	const shown = (w: string) => {
		const s = store.shown(w, keys.get(w) ?? "");
		return s !== undefined && "rows" in s ? s.rows : undefined;
	};
	return { asked, shown };
}

describe("the tile queue with local answers", () => {
	it("draws the tiles local answers give and asks the server for the rest", async () => {
		const { asked, shown } = await served(localOf(["open"]));
		expect(asked).toEqual([["byStatus"]]);
		expect(shown("open")).toEqual([[{ t: "int", v: "local" }]]);
		expect(shown("byStatus")).toEqual([[{ t: "int", v: "server" }]]);
	});

	it("asks the server at once for the tiles the held slices cannot answer, before the local pass ends", async () => {
		const asked: string[][] = [];
		const store = createTileStore(drawn);
		const slow = {
			...localOf(["open"]),
			answer: () =>
				new Promise<Map<string, TileAnswer>>(() => {
					// The local pass never ends here: only what it does not claim is asked for.
				}),
		};
		const queue = createTileQueue(store, () => serverOf(asked), slow);
		queue.update(demand());
		await expect.poll(() => asked).toEqual([["byStatus"]]);
	});

	it("draws nothing from a local pass the server's refusal of the whole dashboard came before", async () => {
		const next = () =>
			Promise.reject(
				new DashboardsError(409, { code: "VERSION_CONFLICT", message: "A newer version." }),
			);
		const refusing = {
			tiles: () => ({ [Symbol.asyncIterator]: () => ({ next }) }),
		} as unknown as DashboardsClient;
		let finish = (_answers: Map<string, TileAnswer>) => {
			// Replaced by the local pass's own resolve.
		};
		const slow = {
			...localOf(["open"]),
			answer: () =>
				new Promise<Map<string, TileAnswer>>((resolve) => {
					finish = resolve;
				}),
		};
		const store = createTileStore(drawn);
		const queue = createTileQueue(store, () => refusing, slow);
		queue.update(demand());
		await expect
			.poll(() => store.shown("open", "k-open"))
			.toMatchObject({ error: { code: "VERSION_CONFLICT" } });
		finish(new Map([["open", answer("open", "local")]]));
		await new Promise((resolve) => {
			setTimeout(resolve, 20);
		});
		expect(store.shown("open", "k-open")).toMatchObject({ error: { code: "VERSION_CONFLICT" } });
	});

	it("asks the server for every tile when the local pass fails", async () => {
		// The tile the held slices could not answer is asked for at once; the rest once the pass fails.
		const { asked } = await served(localOf(["open"], true));
		expect(asked).toEqual([["byStatus"], ["open"]]);
	});

	it("draws nothing from a local pass a later update overtook", async () => {
		const asked: string[][] = [];
		const store = createTileStore(drawn);
		const queue = createTileQueue(store, () => serverOf(asked), localOf(["open", "byStatus"]));
		queue.update(demand());
		const next = new Map([["open", "k-open-2"]]);
		queue.update(demand(next));
		await expect.poll(() => store.shown("open", "k-open-2") !== undefined).toBe(true);
		expect(store.shown("byStatus", "k-status")).toBeUndefined();
		expect(asked).toEqual([]);
	});

	it("only checks local answers against the server's while checking: each that differs is told", async () => {
		const local = localOf(["open"], false, true);
		const { asked, shown } = await served(local);
		expect(asked).toEqual([["open", "byStatus"]]);
		expect(shown("open")).toEqual([[{ t: "int", v: "server" }]]);
		expect(local.told.map((m) => [m.widgetId, m.kind])).toEqual([["open", "answer"]]);
	});

	it("tells each local answer held to check that its tile was refused, where the server's whole request fails", async () => {
		const next = () => Promise.reject(new Error("offline"));
		const failing = {
			tiles: () => ({ [Symbol.asyncIterator]: () => ({ next }) }),
		} as unknown as DashboardsClient;
		const local = localOf(["open"], false, true);
		const store = createTileStore(drawn);
		const queue = createTileQueue(store, () => failing, local);
		queue.update(demand());
		await expect
			.poll(() => local.told.map((m) => [m.widgetId, m.kind]))
			.toEqual([["open", "refused"]]);
	});

	it("tells a click's asker when the server does not answer the tile it asked for, and keeps the local answer", async () => {
		// A stream that fails before its first line.
		const next = () => Promise.reject(new Error("offline"));
		const failing = {
			tiles: () => ({ [Symbol.asyncIterator]: () => ({ next }) }),
		} as unknown as DashboardsClient;
		const store = createTileStore(drawn);
		const queue = createTileQueue(store, () => failing, localOf(["open", "byStatus"]));
		queue.update(demand());
		await expect.poll(() => store.shown("open", "k-open") !== undefined).toBe(true);
		const lost: string[] = [];
		queue.serve("open", () => {
			lost.push("open");
		});
		await expect.poll(() => lost).toEqual(["open"]);
		expect(store.shown("open", "k-open")).toMatchObject({ rows: [[{ t: "int", v: "local" }]] });
	});

	it("keeps the local answer where the server refuses the tile a click asked for, and tells the asker", async () => {
		const refusing = {
			tiles: async function* (body: TilesRequest): AsyncGenerator<TileLine> {
				await Promise.resolve();
				for (const i of body.tiles.keys())
					yield { i, ok: false, error: { code: "FORBIDDEN", message: "No." } };
				yield { done: true };
			},
		} as unknown as DashboardsClient;
		const store = createTileStore(drawn);
		const queue = createTileQueue(store, () => refusing, localOf(["open", "byStatus"]));
		queue.update(demand());
		await expect.poll(() => store.shown("open", "k-open") !== undefined).toBe(true);
		const lost: string[] = [];
		queue.serve("open", () => {
			lost.push("open");
		});
		await expect.poll(() => lost).toEqual(["open"]);
		expect(store.shown("open", "k-open")).toMatchObject({ rows: [[{ t: "int", v: "local" }]] });
	});

	it("tells a click's asker when its tile is no longer asked for: new picks, or the dashboard closed", async () => {
		const asked: string[][] = [];
		const slow = {
			tiles: async function* (body: TilesRequest): AsyncGenerator<TileLine> {
				asked.push(body.tiles.map((t) => t.widgetId));
				await new Promise(() => {
					// Never answers: the picks move on first.
				});
				yield { done: true };
			},
		} as unknown as DashboardsClient;
		const store = createTileStore(drawn);
		const queue = createTileQueue(store, () => slow, localOf(["open", "byStatus"]));
		queue.update(demand());
		await expect.poll(() => store.shown("open", "k-open") !== undefined).toBe(true);
		const lost: string[] = [];
		queue.serve("open", () => {
			lost.push("picks");
		});
		queue.update(demand(new Map([["open", "k-open-2"]])));
		expect(lost).toEqual(["picks"]);
		await expect.poll(() => store.shown("open", "k-open-2") !== undefined).toBe(true);
		queue.serve("open", () => {
			lost.push("closed");
		});
		queue.stop();
		expect(lost).toEqual(["picks", "closed"]);
	});
});
