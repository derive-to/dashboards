import { describe, expect, it } from "vitest";
import { createTileStore } from "../src/tile-store";

/** A store with one tile the network failed and one a sign-in layer turned away, both drawn. */
async function twoFailures() {
	let drawn = 0;
	const store = createTileStore(() => {
		drawn += 1;
	});
	store.put("offline", "k-offline", {
		widgetId: "offline",
		error: { code: "TILES_FAILED", message: "Failed to fetch" },
	});
	store.put("away", "k-away", {
		widgetId: "away",
		error: { code: "TILES_SIGNED_OUT", message: "turned away" },
	});
	await expect.poll(() => drawn).toBe(1);
	return store;
}

describe("the tile store's failures", () => {
	it("on the timer forgets only the failures waiting may heal, keeping a sign-in layer's refusal", async () => {
		const store = await twoFailures();
		expect(store.forgetHealing()).toBe(true);
		// The network's failure is asked for again; the turned-away tile is not.
		expect(store.has("k-offline")).toBe(false);
		expect(store.has("k-away")).toBe(true);
		expect(store.signedOut()).toBe(true);
		// Nothing left that waiting heals: the next tick asks for nothing.
		expect(store.forgetHealing()).toBe(false);
	});

	it("on focus, online or Try again forgets every failure, the sign-in layer's too", async () => {
		const store = await twoFailures();
		store.forgetFailed();
		expect(store.has("k-offline")).toBe(false);
		expect(store.has("k-away")).toBe(false);
		expect(store.signedOut()).toBe(false);
		expect(store.hasFailed()).toBe(false);
	});
});

describe("a tile that still shows an earlier answer", () => {
	const answer = (widgetId: string) => ({ widgetId, answer: { columns: [], rows: [] } }) as never;
	const failure = (widgetId: string) => ({
		widgetId,
		error: { code: "TILES_FAILED", message: "Failed to fetch" },
	});

	/** Two tiles answered for one pick, then both failed for the next. */
	async function twoStale() {
		let drawn = 0;
		const store = createTileStore(() => {
			drawn += 1;
		});
		const settle = async () => {
			const before = drawn;
			await expect.poll(() => drawn).toBeGreaterThan(before);
		};
		store.put("one", "one-old", answer("one"));
		store.put("two", "two-old", answer("two"));
		await settle();
		store.put("one", "one-new", failure("one"));
		store.put("two", "two-new", failure("two"));
		await settle();
		return { store, settle };
	}
	const stale = (store: Awaited<ReturnType<typeof twoStale>>["store"]) => [
		store.stale("one", "one-new"),
		store.stale("two", "two-new"),
	];

	it("says so until its own answer is in: a try that answers one tile does not clear the other", async () => {
		// The retry forgot every failure before its answers came, so a tile still waiting showed
		// the earlier pick's number with nothing to say it was not this pick's.
		const { store, settle } = await twoStale();
		expect(stale(store)).toEqual(["failed", "failed"]);
		store.forgetFailed();
		expect(store.has("one-new")).toBe(false);
		expect(stale(store)).toEqual(["failed", "failed"]);
		store.put("one", "one-new", answer("one"));
		await settle();
		expect(stale(store)).toEqual([undefined, "failed"]);
		store.put("two", "two-new", answer("two"));
		await settle();
		expect(stale(store)).toEqual([undefined, undefined]);
	});

	it("says so through the timer's try too", async () => {
		const { store } = await twoStale();
		expect(store.forgetHealing()).toBe(true);
		expect(stale(store)).toEqual(["failed", "failed"]);
	});
});
