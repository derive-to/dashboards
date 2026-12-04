import { describe, expect, it } from "vitest";
import { createApp, h, nextTick, reactive } from "vue";
import { DashboardList } from "../src/components";
import type { Load, Settings, Stage } from "../src/parts";
import { providerWith } from "../src/provider";
import { fakeClient, nothingAsked } from "./fake";

/** A React side that keeps the settings of each draw. */
function recording() {
	const drawn: Settings[] = [];
	const stage: Stage = {
		draw: (settings) => {
			drawn.push(settings);
		},
		close: () => {},
	};
	const load: Load = () => Promise.resolve(() => stage);
	return { drawn, load };
}

const settle = async () => {
	for (let i = 0; i < 5; i++) {
		// oxlint-disable-next-line no-await-in-loop -- a few turns for the island to load and draw
		await nextTick();
		// oxlint-disable-next-line no-await-in-loop
		await new Promise((resolve) => {
			setTimeout(resolve, 0);
		});
	}
};

describe("the Vue provider's context", () => {
	it("is handed to React as a copy, and a change deep inside a reactive one is seen", async () => {
		const { drawn, load } = recording();
		const Provider = providerWith(load);
		const context = reactive({ region: "eu", picks: { team: "core" } });
		const app = createApp({
			render: () =>
				h(Provider, { client: fakeClient(nothingAsked()), context }, () => [
					h(DashboardList, { onOpen: () => {} }),
				]),
		});
		app.mount(document.createElement("div"));
		await settle();
		expect(drawn.at(-1)?.context).toEqual({ region: "eu", picks: { team: "core" } });
		context.picks.team = "web";
		await settle();
		expect(drawn.at(-1)?.context).toEqual({ region: "eu", picks: { team: "web" } });
		app.unmount();
	});

	it("is none when it is left out, never false", async () => {
		const { drawn, load } = recording();
		const app = createApp({
			render: () =>
				h(providerWith(load), { client: fakeClient(nothingAsked()) }, () => [
					h(DashboardList, { onOpen: () => {} }),
				]),
		});
		app.mount(document.createElement("div"));
		await settle();
		expect(drawn.at(-1)?.context).toBeUndefined();
		app.unmount();
	});

	it("hands a boolean context to React as it is", async () => {
		const { drawn, load } = recording();
		const app = createApp({
			render: () =>
				h(providerWith(load), { client: fakeClient(nothingAsked()), context: false }, () => [
					h(DashboardList, { onOpen: () => {} }),
				]),
		});
		app.mount(document.createElement("div"));
		await settle();
		expect(drawn.at(-1)?.context).toBe(false);
		app.unmount();
	});

	it("hands a context that holds itself to React as it is, to be refused there", async () => {
		const { drawn, load } = recording();
		const looped: Record<string, unknown> = reactive({ region: "eu" });
		looped["self"] = looped;
		const app = createApp({
			render: () =>
				h(providerWith(load), { client: fakeClient(nothingAsked()), context: looped }, () => [
					h(DashboardList, { onOpen: () => {} }),
				]),
		});
		app.mount(document.createElement("div"));
		await settle();
		expect(drawn.at(-1)?.context).toBeDefined();
		app.unmount();
	});
});
