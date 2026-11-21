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
