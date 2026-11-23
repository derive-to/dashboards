// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { Dashboard, DashboardList } from "../src/components";
import type { Load } from "../src/parts";
import { providerWith } from "../src/provider";
import { fakeClient, nothingAsked } from "./fake";

describe("on a server (Nuxt, or any Vue server render)", () => {
	it("draws each part's stand-in with no document, and loads no React", async () => {
		let loads = 0;
		const load: Load = () => {
			loads += 1;
			return Promise.reject(new Error("React is not for the server."));
		};
		const asked = nothingAsked();
		const Provider = providerWith(load);
		const html = await renderToString(
			createSSRApp({
				render: () =>
					h(Provider, { client: fakeClient(asked) }, () => [
						h(Dashboard, { id: "default:overview", class: "board" }),
						h(DashboardList, { onOpen: () => {} }),
					]),
			}),
		);
		expect(typeof document).toBe("undefined");
		expect(html).toContain('<div data-dd-island="loading" class="board">');
		expect(html).toContain('<p class="dd-tile-state" role="status">Loading</p>');
		expect([loads, asked.dashboards, asked.lists]).toEqual([0, [], 0]);
	});
});
