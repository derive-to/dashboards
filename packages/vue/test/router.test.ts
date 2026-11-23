import { type ViewState, withView } from "@derive-to/dashboards-core";
import { decodeView } from "@derive-to/dashboards-core/schema";
import type { ViewChange } from "@derive-to/dashboards-react";
import { afterEach, describe, expect, it } from "vitest";
import { createApp, defineComponent, h, shallowRef, watch } from "vue";
import { createMemoryHistory, createRouter, RouterView, useRoute, useRouter } from "vue-router";
import { Dashboard, DashboardsProvider } from "../src/index";
import { fakeClient, nothingAsked } from "./fake";

// The recipe docs/vue.md gives for keeping the view in the address with vue-router, run on
// vue-router itself: a change the dashboard makes is written to the address, the address
// changing under it (Back, Forward, a link) is shown, and the page's own writes are never
// read back, however the router spells them.

/** How often the page read its view back from the address. */
const counted = { reads: 0 };

/** The view of the page's address, kept in step with it both ways: the recipe, as documented. */
function useAddressView() {
	const route = useRoute();
	const router = useRouter();
	// The query as the address spells it; `route.query` holds it by key, decoded.
	const query = () => new URL(route.fullPath, "http://app").searchParams;
	const start = decodeView(query());
	const view = shallowRef<ViewState>(start.view);
	let written = query().toString();
	// Back, Forward or a link changed the address: show the view it holds.
	watch(
		() => route.fullPath,
		() => {
			const now = query().toString();
			if (now === written) return;
			written = now;
			counted.reads += 1;
			view.value = decodeView(query()).view;
		},
	);
	const onViewChange = (next: ViewState, change: ViewChange) => {
		view.value = next;
		// Your own parameters stay.
		written = withView(query(), next).toString();
		const to = `${route.path}?${written}`;
		void (change.history === "push" ? router.push(to) : router.replace(to));
	};
	return { view, dropped: start.dropped, onViewChange };
}

const told: { onViewChange?: (next: ViewState, change: ViewChange) => void } = {};

const AnalyticsPage = defineComponent({
	setup() {
		const { view, dropped, onViewChange } = useAddressView();
		told.onViewChange = onViewChange;
		return () =>
			h(Dashboard, {
				id: "default:overview",
				view: view.value,
				linkDropped: dropped,
				onViewChange,
			});
	},
});

const open: (() => void)[] = [];
afterEach(() => {
	for (const unmount of open.splice(0)) unmount();
	counted.reads = 0;
});

/** The page at an address, in an app with a router. */
async function at(address: string) {
	const router = createRouter({
		history: createMemoryHistory(),
		routes: [{ path: "/analytics", component: AnalyticsPage }],
	});
	await router.push(address);
	const el = document.createElement("div");
	document.body.append(el);
	const app = createApp({
		render: () =>
			h(DashboardsProvider, { client: fakeClient(nothingAsked()) }, () => h(RouterView)),
	});
	app.use(router);
	app.mount(el);
	open.push(() => {
		app.unmount();
		el.remove();
	});
	const tab = (name: string) =>
		[...el.querySelectorAll<HTMLElement>("[role=tab]")].find((t) => t.textContent === name);
	const selected = () => el.querySelector('[role=tab][aria-selected="true"]')?.textContent;
	await expect.poll(() => tab("Delivery")).toBeDefined();
	return { router, tab, selected, address: () => router.currentRoute.value.fullPath };
}

describe("the view kept in the address with vue-router", () => {
	it("opens on the tab a link names", async () => {
		const page = await at("/analytics?dd.tab=more");
		expect(page.selected()).toBe("Delivery");
	});

	it("writes a change beside the page's own parameters, and does not read its own write back", async () => {
		const page = await at("/analytics?team=7");
		page.tab("Delivery")?.click();
		await expect.poll(page.address).toBe("/analytics?team=7&dd.tab=more");
		await expect.poll(page.selected).toBe("Delivery");
		expect(counted.reads).toBe(0);
	});

	it("shows the view of an address that changed under it, as Back does", async () => {
		const page = await at("/analytics?team=7");
		page.tab("Delivery")?.click();
		await expect.poll(page.selected).toBe("Delivery");
		await page.router.push("/analytics?team=7");
		await expect.poll(page.selected).toBe("Overview");
		expect(counted.reads).toBe(1);
	});

	it("knows its own write however the router spells it: spaces, commas, colons and braces", async () => {
		const page = await at("/analytics");
		const picked: ViewState = {
			picks: { status: { op: "in", values: ["in review", "a,b:c", "{x}", "50% & more+"] } },
		};
		told.onViewChange?.(picked, { history: "push" });
		await expect.poll(page.address).toContain("dd.");
		const round = decodeView(new URL(page.address(), "http://app").searchParams);
		expect(round.view).toEqual(picked);
		expect(counted.reads).toBe(0);
	});
});
