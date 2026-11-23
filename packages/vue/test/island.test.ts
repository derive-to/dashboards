import { describe, expect, it } from "vitest";
import { createIsland } from "../src/island";
import type { Load, Part, Settings, Stage } from "../src/parts";
import { fakeClient, nothingAsked } from "./fake";

const settings: Settings = { client: fakeClient(nothingAsked()) };

/** A part by key, which records what it was told. */
function part(key: string, heard: string[] = []): Part {
	return {
		key,
		at: document.createElement("div"),
		attempt: 0,
		kind: "list",
		props: { onOpen: () => {} },
		onDrawn: () => {},
		onFailed: (error) => {
			heard.push(`${key}: ${String(error)}`);
		},
	};
}

/** A stage that records each draw as the keys it was asked to draw, and whether it was closed. */
function recording() {
	const draws: string[][] = [];
	const state = { opened: 0, closed: false };
	const stage: Stage = {
		draw: (_settings, parts) => {
			draws.push(parts.map((p) => p.key));
		},
		close: () => {
			state.closed = true;
		},
	};
	const load: Load = () =>
		Promise.resolve(() => {
			state.opened += 1;
			return stage;
		});
	return { draws, state, load };
}

/** A load that fails the first time it is asked, and loads after that. */
function failingOnce(load: Load): Load {
	let tries = 0;
	return () => {
		tries += 1;
		return tries === 1 ? Promise.reject(new Error("offline")) : load();
	};
}

/** Lets every promise and microtask queued so far run. */
const settled = () =>
	new Promise<void>((done) => {
		setTimeout(done, 0);
	});

describe("an island", () => {
	it("loads React once, for the first part shown, and draws every part shown by then", async () => {
		const { draws, state, load } = recording();
		const island = createIsland({ load, settings: () => settings, onError: () => {} });
		island.show(part("a"));
		island.show(part("b"));
		await settled();
		expect(state.opened).toBe(1);
		expect(draws).toEqual([["a", "b"]]);
	});

	it("draws once for every change made in one turn, each part where it first stood", async () => {
		const { draws, load } = recording();
		const island = createIsland({ load, settings: () => settings, onError: () => {} });
		island.show(part("a"));
		island.show(part("b"));
		await settled();
		island.show(part("a"));
		island.show(part("c"));
		island.hide("b");
		island.redraw();
		await settled();
		expect(draws).toEqual([
			["a", "b"],
			["a", "c"],
		]);
	});

	it("asks for nothing until a part is shown", async () => {
		const { state, load } = recording();
		const island = createIsland({ load, settings: () => settings, onError: () => {} });
		island.redraw();
		island.hide("a");
		await settled();
		expect(state.opened).toBe(0);
	});

	it("tells every part and the host of a failed load, once, and loads again for the next part shown", async () => {
		const { draws, load } = recording();
		const heard: string[] = [];
		const island = createIsland({
			load: failingOnce(load),
			settings: () => settings,
			onError: (error) => {
				heard.push(`host: ${String(error)}`);
			},
		});
		island.show(part("a", heard));
		island.show(part("b", heard));
		await settled();
		expect(heard).toEqual(["a: Error: offline", "b: Error: offline", "host: Error: offline"]);
		expect(draws).toEqual([]);
		island.show({ ...part("a", heard), attempt: 1 });
		await settled();
		expect(draws).toEqual([["a", "b"]]);
	});

	it("never opens a stage that arrives after it was closed, and closes the one it has", async () => {
		const late = recording();
		const closedEarly = createIsland({
			load: late.load,
			settings: () => settings,
			onError: () => {},
		});
		closedEarly.show(part("a"));
		closedEarly.close();
		await settled();
		expect(late.state.opened).toBe(0);

		const { draws, state, load } = recording();
		const island = createIsland({ load, settings: () => settings, onError: () => {} });
		island.show(part("a"));
		await settled();
		island.close();
		island.show(part("b"));
		await settled();
		expect(state.closed).toBe(true);
		expect(draws).toEqual([["a"]]);
	});
});
