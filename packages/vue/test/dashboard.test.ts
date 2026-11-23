import type { ViewState } from "@derive-to/dashboards-core";
import type { ViewChange } from "@derive-to/dashboards-react";
import { afterEach, describe, expect, it } from "vitest";
import { h, nextTick, ref, shallowRef, type VNode } from "vue";
import { Dashboard, DashboardList, DashboardsProvider } from "../src/index";
import { fakeClient, nothingAsked } from "./fake";
import { found, mount } from "./mounted";

const open: (() => void)[] = [];
afterEach(() => {
	for (const unmount of open.splice(0)) unmount();
});

/** A dashboard with `editable` as given, or left out. */
const board = (editable: boolean | undefined) =>
	h(
		Dashboard,
		editable === undefined ? { id: "default:overview" } : { id: "default:overview", editable },
	);

/** A view a host keeps on the first tab, whatever the dashboard asks for. */
const STAYS: ViewState = { picks: {}, tab: "main" };

/** A node while it is shown, as `v-if` gives one. */
const when = (shown: boolean, node: () => VNode) => (shown ? node() : null);

/** Mounts a page, and takes it away after the test. */
function page(render: Parameters<typeof mount>[0]) {
	const mounted = mount(render);
	open.push(mounted.unmount);
	return mounted;
}

describe("<Dashboard> in a Vue app", () => {
	it("shows the loading skeleton at once, then the React dashboard in its own element", async () => {
		const client = fakeClient(nothingAsked());
		const { el } = page(() =>
			h(DashboardsProvider, { client, locale: "en-US" }, () =>
				h(Dashboard, { id: "default:overview", class: "analytics" }),
			),
		);
		const island = found(el, ".analytics");
		expect(island.dataset.ddIsland).toBe("loading");
		expect(found(island, ".dd-dashboard-loading [role=status]").textContent).toBe("Loading");
		await expect.poll(() => island.textContent).toContain("1,234");
		expect(island.dataset.ddIsland).toBe("drawn");
		expect(island.textContent).toContain("Acme overview");
		// The stand-in is gone: the one dashboard in the element is React's.
		expect(island.querySelectorAll(".dd-dashboard")).toHaveLength(1);
		expect(island.querySelector(".dd-dashboard-loading")).toBeNull();
	});

	it("draws again with a prop the host changes", async () => {
		const tiles = ref<"sheet" | "cards">("sheet");
		const client = fakeClient(nothingAsked());
		const { el } = page(() =>
			h(DashboardsProvider, { client }, () =>
				h(Dashboard, { id: "default:overview", tiles: tiles.value }),
			),
		);
		await expect
			.poll(() => el.querySelector<HTMLElement>(".dd-dashboard")?.dataset.tiles)
			.toBe("sheet");
		tiles.value = "cards";
		await expect
			.poll(() => el.querySelector<HTMLElement>(".dd-dashboard")?.dataset.tiles)
			.toBe("cards");
	});

	it("leaves a boolean the host did not give ungiven: an editor still gets Edit", async () => {
		const editable = shallowRef<boolean>();
		const client = fakeClient(nothingAsked(), undefined, true);
		const edit = (root: ParentNode) =>
			[...root.querySelectorAll("button")].some((b) => b.textContent === "Edit");
		const { el } = page(() => h(DashboardsProvider, { client }, () => board(editable.value)));
		await expect.poll(() => edit(el)).toBe(true);
		editable.value = false;
		await expect.poll(() => edit(el)).toBe(false);
	});

	it("tells a listener what React tells its callback, and shows the view handed back", async () => {
		const view = shallowRef<ViewState>({ picks: {} });
		const heard: [ViewState, ViewChange][] = [];
		const client = fakeClient(nothingAsked());
		const { el } = page(() =>
			h(DashboardsProvider, { client }, () =>
				h(Dashboard, {
					id: "default:overview",
					view: view.value,
					onViewChange: (next: ViewState, change: ViewChange) => {
						heard.push([next, change]);
						view.value = next;
					},
				}),
			),
		);
		const tab = (name: string) =>
			[...el.querySelectorAll<HTMLElement>("[role=tab]")].find((t) => t.textContent === name);
		await expect.poll(() => tab("Delivery")).toBeDefined();
		tab("Delivery")?.click();
		await expect.poll(() => heard).toEqual([[{ picks: {}, tab: "more" }, { history: "replace" }]]);
		await expect.poll(() => tab("Delivery")?.getAttribute("aria-selected")).toBe("true");
	});

	it("shows the host's view and not its own: a change the host does not take is not made", async () => {
		const heard: ViewState[] = [];
		const client = fakeClient(nothingAsked());
		const { el } = page(() =>
			h(DashboardsProvider, { client }, () =>
				h(Dashboard, {
					id: "default:overview",
					view: STAYS,
					// The host hears of the change and keeps its view as it was.
					onViewChange: (next: ViewState) => {
						heard.push(next);
					},
				}),
			),
		);
		const selected = () => el.querySelector('[role=tab][aria-selected="true"]')?.textContent;
		await expect.poll(selected).toBe("Overview");
		[...el.querySelectorAll<HTMLElement>("[role=tab]")].at(1)?.click();
		await expect.poll(() => heard).toEqual([{ picks: {}, tab: "more" }]);
		// Left to itself the dashboard would now show Delivery; it shows what the host passes.
		await new Promise<void>((done) => {
			setTimeout(done, 50);
		});
		expect(selected()).toBe("Overview");
	});

	it("starts another dashboard when the id changes", async () => {
		const id = ref("default:overview");
		const asked = nothingAsked();
		const { el } = page(() =>
			h(DashboardsProvider, { client: fakeClient(asked) }, () => h(Dashboard, { id: id.value })),
		);
		await expect.poll(() => el.textContent).toContain("1,234");
		id.value = "default:delivery";
		await expect.poll(() => asked.dashboards).toEqual(["default:overview", "default:delivery"]);
	});

	it("says what to wrap it in when there is no provider", () => {
		const { errors } = page(() => h(Dashboard, { id: "default:overview" }));
		expect(String(errors[0])).toContain('Wrap the dashboard in <DashboardsProvider :client="…">.');
	});
});

describe("parts of one provider", () => {
	it("share one cache: two lists ask for the list once, and two providers ask twice", async () => {
		const one = nothingAsked();
		const two = nothingAsked();
		const onOpen = () => {};
		const { el } = page(() =>
			h("div", [
				h(DashboardsProvider, { client: fakeClient(one) }, () => [
					h(DashboardList, { onOpen }),
					h(DashboardList, { onOpen }),
				]),
				h(DashboardsProvider, { client: fakeClient(two) }, () => h(DashboardList, { onOpen })),
				h(DashboardsProvider, { client: fakeClient(two) }, () => h(DashboardList, { onOpen })),
			]),
		);
		await expect.poll(() => el.querySelectorAll(".dd-list").length).toBe(4);
		await expect.poll(() => el.querySelectorAll(".dd-list-open").length).toBe(8);
		expect([one.lists, two.lists]).toEqual([1, 2]);
	});

	it("tell the host which dashboard was picked in the list", async () => {
		const picked: string[] = [];
		const { el } = page(() =>
			h(DashboardsProvider, { client: fakeClient(nothingAsked()) }, () =>
				h(DashboardList, {
					current: "default:overview",
					onOpen: (id: string) => {
						picked.push(id);
					},
				}),
			),
		);
		await expect.poll(() => el.querySelectorAll(".dd-list-open").length).toBe(2);
		found(el, '.dd-list-open[aria-label="Delivery"]').click();
		expect(picked).toEqual(["default:delivery"]);
		expect(found(el, '[aria-current="page"]').getAttribute("aria-label")).toBe("Overview");
	});

	it("go when their component goes, and the rest stay", async () => {
		const shown = ref(true);
		const client = fakeClient(nothingAsked());
		const { el } = page(() =>
			h(DashboardsProvider, { client }, () => [
				h(DashboardList, { onOpen: () => {} }),
				when(shown.value, () => h(Dashboard, { id: "default:overview" })),
			]),
		);
		await expect.poll(() => el.textContent).toContain("1,234");
		const island = found(el, "[data-dd-island] .dd-dashboard").closest<HTMLElement>(
			"[data-dd-island]",
		);
		shown.value = false;
		await nextTick();
		expect(el.querySelector(".dd-dashboard")).toBeNull();
		// Vue took the element off the page; React must let go of what it drew in it, too.
		await expect.poll(() => island?.querySelector(".dd-dashboard")).toBeNull();
		expect(island?.isConnected).toBe(false);
		expect(el.querySelectorAll(".dd-list-open")).toHaveLength(2);
	});

	it("are all taken down with the app", async () => {
		const client = fakeClient(nothingAsked());
		const mounted = mount(() =>
			h(DashboardsProvider, { client }, () => h(Dashboard, { id: "default:overview" })),
		);
		await expect.poll(() => mounted.el.textContent).toContain("1,234");
		const island = found(mounted.el, "[data-dd-island]");
		mounted.unmount();
		// React has let go of what it drew, in an element no longer on the page.
		await expect.poll(() => island.querySelector(".dd-dashboard")).toBeNull();
		expect(mounted.errors).toEqual([]);
	});
});
