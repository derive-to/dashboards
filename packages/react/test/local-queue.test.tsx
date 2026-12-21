import type { TileAnswer, TileLine, TilesRequest } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { type DashboardsClient, DashboardsError } from "../src/client";
import { modeOf } from "../src/local-mode";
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
		arrived: () => () => {
			// No slices arrive here: the local pass reads them.
		},
		claims: (d: LocalDemand) => new Set(d.missing.filter((w) => answers.includes(w))),
		mismatch: (m: Parameters<LocalTiles["mismatch"]>[0]) => {
			// A comparison that found them the same is no mismatch.
			if (m.kind !== "same") told.push(m);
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

	it("leaves a later click to its own stream: an ended stream that unwinds late tells no asker", async () => {
		// Each request waits until the test lets it go on, then answers its tiles.
		const gates: (() => void)[] = [];
		const gated = {
			tiles: async function* (body: TilesRequest): AsyncGenerator<TileLine> {
				await new Promise<void>((resolve) => {
					gates.push(resolve);
				});
				for (const [i, t] of body.tiles.entries())
					yield { i, ok: true, result: answer(t.widgetId, "server") };
				yield { done: true };
			},
		} as unknown as DashboardsClient;
		const store = createTileStore(drawn);
		const queue = createTileQueue(store, () => gated, localOf(["open", "byStatus"]));
		queue.update(demand());
		await expect.poll(() => store.shown("open", "k-open") !== undefined).toBe(true);
		const lost: string[] = [];
		queue.serve("open", () => {
			lost.push("first");
		});
		await expect.poll(() => gates.length).toBe(1);
		// The viewer picks away (the first click is told) and back, and clicks the tile again.
		queue.update(demand(new Map([["open", "k-open-2"]])));
		queue.update(demand());
		await expect.poll(() => store.shown("open", "k-open") !== undefined).toBe(true);
		queue.serve("open", () => {
			lost.push("second");
		});
		await expect.poll(() => gates.length).toBe(2);
		// The first, ended stream unwinds only now: the second click is not its to tell.
		gates[0]?.();
		await new Promise((resolve) => {
			setTimeout(resolve, 20);
		});
		expect(lost).toEqual(["first"]);
	});
});

describe("local answers checked when slices arrive after the server answered", () => {
	/** Local answers whose slices arrive only when the test says, then answer every tile with `v`. */
	function arriving(v: string) {
		const listeners = new Set<() => void>();
		let held = false;
		const told: { widgetId: string; kind: string }[] = [];
		const local = {
			...localOf([], false, true),
			arrived: (listener: () => void) => {
				listeners.add(listener);
				return () => {
					listeners.delete(listener);
				};
			},
			claims: () => new Set<string>(),
			answer: async (d: LocalDemand) => {
				await Promise.resolve();
				return new Map(held ? d.missing.map((w) => [w, answer(w, v)] as const) : []);
			},
			mismatch: (m: { widgetId: string; kind: string }) => {
				told.push({ widgetId: m.widgetId, kind: m.kind });
			},
		};
		const arrive = () => {
			held = true;
			for (const listener of listeners) listener();
		};
		return { local: local as unknown as LocalTiles, told, arrive };
	}

	it("compares each tile the server drew once its slices arrive, and tells each once", async () => {
		const { local, told, arrive } = arriving("server");
		const store = createTileStore(drawn);
		const queue = createTileQueue(store, () => serverOf([]), local);
		queue.update(demand());
		await expect.poll(() => store.shown("open", "k-open") !== undefined).toBe(true);
		await expect.poll(() => store.shown("byStatus", "k-status") !== undefined).toBe(true);
		expect(told).toEqual([]);
		arrive();
		await expect
			.poll(() => told.map((t) => [t.widgetId, t.kind]))
			.toEqual([
				["open", "same"],
				["byStatus", "same"],
			]);
		// Slices read again (five minutes on) do not compare the same tiles again.
		arrive();
		await new Promise((resolve) => {
			setTimeout(resolve, 20);
		});
		expect(told).toHaveLength(2);
	});

	it("finishes the comparison when a pick keeps the tile's key meanwhile", async () => {
		const { local, told, arrive } = arriving("server");
		// Each local answer waits until the test lets every waiting one go on.
		const gates: (() => void)[] = [];
		const releaseAll = () => {
			for (const gate of gates.splice(0)) gate();
		};
		const slow = {
			...local,
			answer: async (d: LocalDemand) => {
				await new Promise<void>((resolve) => {
					gates.push(resolve);
				});
				return local.answer(d);
			},
		};
		const store = createTileStore(drawn);
		const queue = createTileQueue(store, () => serverOf([]), slow);
		queue.update(demand());
		await expect.poll(() => gates.length).toBe(1);
		releaseAll();
		await expect.poll(() => store.shown("byStatus", "k-status") !== undefined).toBe(true);
		arrive();
		await expect.poll(() => gates.length).toBe(1);
		// A pick that keeps both keys, while the comparison waits for its local answers.
		queue.update(demand());
		await expect.poll(() => gates.length).toBe(2);
		releaseAll();
		await expect.poll(() => told.map((t) => t.kind)).toEqual(["same", "same"]);
	});

	it("compares again after the host stops checking and starts again", async () => {
		const { local, told, arrive } = arriving("server");
		let checking = true;
		const switching = { ...local, checking: () => checking };
		const store = createTileStore(drawn);
		const queue = createTileQueue(store, () => serverOf([]), switching);
		queue.update(demand());
		await expect.poll(() => store.shown("byStatus", "k-status") !== undefined).toBe(true);
		arrive();
		await expect.poll(() => told).toHaveLength(2);
		// Drawing, then checking again: the board asks anew (as useTiles does) and compares again.
		checking = false;
		queue.update(demand());
		checking = true;
		store.clear();
		queue.update(demand());
		await expect.poll(() => store.shown("byStatus", "k-status") !== undefined).toBe(true);
		arrive();
		await expect.poll(() => told).toHaveLength(4);
	});

	it("tells a tile whose local answer differs from the one the server drew", async () => {
		const { local, told, arrive } = arriving("local");
		const store = createTileStore(drawn);
		const queue = createTileQueue(store, () => serverOf([]), local);
		queue.update(demand());
		await expect.poll(() => store.shown("byStatus", "k-status") !== undefined).toBe(true);
		arrive();
		await expect.poll(() => told.map((t) => t.kind)).toEqual(["answer", "answer"]);
		expect(store.shown("open", "k-open")).toMatchObject({ rows: [[{ t: "int", v: "server" }]] });
	});
});

describe("a host that stops checking while a local pass runs", () => {
	it("draws nothing from the pass that started checking", async () => {
		let checking = true;
		let finish = (_answers: Map<string, TileAnswer>) => {
			// Replaced by the local pass's own resolve.
		};
		const local = {
			...localOf(["open"], false, true),
			checking: () => checking,
			answer: () =>
				new Promise<Map<string, TileAnswer>>((resolve) => {
					finish = resolve;
				}),
		};
		const never = {
			tiles: () => ({
				[Symbol.asyncIterator]: () => ({
					next: () =>
						new Promise(() => {
							// The server has not answered yet.
						}),
				}),
			}),
		} as unknown as DashboardsClient;
		const store = createTileStore(drawn);
		const queue = createTileQueue(store, () => never, local);
		queue.update(demand());
		checking = false;
		finish(new Map([["open", answer("open", "local")]]));
		await new Promise((resolve) => {
			setTimeout(resolve, 20);
		});
		expect(store.shown("open", "k-open")).toBeUndefined();
	});
});

describe("the mode a provider's `local` sets", () => {
	it("checks with `onCheck` alone, as with `onMismatch`", () => {
		expect(modeOf()).toBe("off");
		expect(modeOf({})).toBe("on");
		expect(modeOf({ onCheck: () => {} })).toBe("check");
		expect(modeOf({ onMismatch: () => {} })).toBe("check");
	});
});
