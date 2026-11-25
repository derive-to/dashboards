import type { TileRendererProps } from "@derive-to/dashboards-react";
import type { DashboardsClient } from "@derive-to/dashboards-react/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { h, shallowRef } from "vue";
import { Dashboard, DashboardList } from "../src/components";
import type { Load, TileAt } from "../src/parts";
import { DashboardsProvider, providerWith } from "../src/provider";
import { openStage } from "../src/react/stage";
import { doc, fakeClient, nothingAsked } from "./fake";
import { found, mount } from "./mounted";

const open: (() => void)[] = [];
afterEach(() => {
	for (const unmount of open.splice(0)) unmount();
	vi.restoreAllMocks();
});

function page(render: Parameters<typeof mount>[0]) {
	const mounted = mount(render);
	open.push(mounted.unmount);
	return mounted;
}

/** A load that fails as a page behind a deploy does, as many times as asked, then works. */
function flaky(failures: number): { load: Load; tries: () => number } {
	let tries = 0;
	return {
		load: () => {
			tries += 1;
			return tries > failures
				? Promise.resolve(openStage)
				: Promise.reject(new Error("Failed to fetch dynamically imported module"));
		},
		tries: () => tries,
	};
}

const button = (root: ParentNode, name: string) =>
	[...root.querySelectorAll("button")].find((b) => b.textContent === name);

describe("React could not be loaded", () => {
	it("says so in each part's place, tells the host, and draws when Try again works", async () => {
		const { load, tries } = flaky(1);
		const Provider = providerWith(load);
		const told: unknown[] = [];
		const tiles: unknown[] = [];
		const { el } = page(() =>
			h(
				Provider,
				{
					client: fakeClient(nothingAsked()),
					onError: (error: unknown, tile?: TileAt) => {
						told.push(error);
						tiles.push(tile);
					},
				},
				() => [
					h(Dashboard, { id: "default:overview", class: "board" }),
					h(DashboardList, { onOpen: () => {}, class: "list" }),
				],
			),
		);
		const board = found(el, ".board");
		const list = found(el, ".list");
		await expect.poll(() => board.dataset.ddIsland).toBe("failed");
		expect(found(board, "[role=alert]").textContent).toBe(
			"This dashboard could not be loaded. Try again",
		);
		expect(found(list, "[role=alert]").textContent).toBe(
			"The dashboards could not be loaded. Try again",
		);
		expect(told.map(String)).toEqual(["Error: Failed to fetch dynamically imported module"]);
		// No tile threw: React was never loaded.
		expect(tiles).toEqual([undefined]);
		button(board, "Try again")?.click();
		// The one retry loads React for both: the list beside it is drawn too.
		await expect.poll(() => board.textContent).toContain("1,234");
		await expect.poll(() => list.querySelectorAll(".dd-list-open").length).toBe(2);
		expect(el.querySelector("[role=alert]")).toBeNull();
		expect(tries()).toBe(2);
	});

	it("says it in the host's own words, or draws the host's own slot", async () => {
		const Provider = providerWith(flaky(Number.POSITIVE_INFINITY).load);
		const { el } = page(() =>
			h(
				Provider,
				{
					client: fakeClient(nothingAsked()),
					messages: { dashboardFailed: "Tableau indisponible.", drillRetry: "Réessayer" },
				},
				() => [
					h(Dashboard, { id: "a", class: "words" }),
					h(
						Dashboard,
						{ id: "b", class: "slot" },
						{
							error: ({ error }: { error: unknown }) => h("p", { class: "mine" }, String(error)),
						},
					),
				],
			),
		);
		await expect
			.poll(() => el.querySelector(".words [role=alert]")?.textContent)
			.toBe("Tableau indisponible. Réessayer");
		expect(found(el, ".slot .mine").textContent).toContain("Failed to fetch");
	});

	it("shows the host's own skeleton while it loads", () => {
		const never: Load = () => new Promise(() => {});
		const Provider = providerWith(never);
		const { el } = page(() =>
			h(Provider, { client: fakeClient(nothingAsked()) }, () =>
				h(Dashboard, { id: "a" }, { loading: () => h("p", { class: "mine" }, "One moment") }),
			),
		);
		expect(found(el, "[data-dd-island=loading] .mine").textContent).toBe("One moment");
		expect(el.querySelector(".dd-dashboard-loading")).toBeNull();
	});
});

describe("a tile whose renderer throws while React draws it", () => {
	it("says so in the tile in the dashboard's words, leaves the dashboard and the part beside it drawn, and tells the host what threw", async () => {
		// React writes what a boundary caught to the console.
		vi.spyOn(console, "error").mockImplementation(() => {});
		const told: unknown[] = [];
		const tiles: unknown[] = [];
		const broken = {
			...doc,
			widgets: { open: { kind: "boom", title: "Open tasks", queries: {} } },
		};
		const Boom = (_props: TileRendererProps) => {
			throw new Error("A renderer of the host's threw.");
		};
		const { el } = page(() =>
			h(
				DashboardsProvider,
				{
					client: fakeClient(nothingAsked(), broken),
					renderers: { boom: Boom },
					onError: (error: unknown, tile?: TileAt) => {
						told.push(error);
						tiles.push(tile);
					},
				},
				() => [
					h(Dashboard, { id: "default:overview", class: "board" }),
					h(DashboardList, { onOpen: () => {}, class: "list" }),
				],
			),
		);
		const list = found(el, ".list");
		await expect.poll(() => list.querySelectorAll(".dd-list-open").length).toBe(2);
		await expect
			.poll(() => el.querySelector(".board [role=alert]")?.textContent)
			.toBe("This tile could not be drawn.");
		expect(el.querySelector(".board [role=alert]")?.closest(".dd-tile")?.textContent).toContain(
			"Open tasks",
		);
		expect(list.querySelectorAll(".dd-list-open")).toHaveLength(2);
		expect(told.map(String)).toEqual(["Error: A renderer of the host's threw."]);
		expect(tiles).toEqual([
			{ widgetId: "open", kind: "boom", componentStack: expect.stringContaining("Boom") as string },
		]);
	});
});

describe("the provider itself cannot be drawn", () => {
	it("says so in every part's place, tells the host once, and draws once it can be", async () => {
		// React writes what a boundary caught to the console.
		vi.spyOn(console, "error").mockImplementation(() => {});
		// A host whose client is not there yet: nothing a single part did, and no part can be drawn.
		const client = shallowRef<DashboardsClient | null>(null);
		const told: unknown[] = [];
		const tiles: unknown[] = [];
		const { el } = page(() =>
			h(
				DashboardsProvider,
				{
					client: client.value as DashboardsClient,
					onError: (error: unknown, tile?: TileAt) => {
						told.push(error);
						tiles.push(tile);
					},
				},
				() => [
					h(Dashboard, { id: "default:overview", class: "board" }),
					h(DashboardList, { onOpen: () => {}, class: "list" }),
				],
			),
		);
		const board = found(el, ".board");
		const list = found(el, ".list");
		await expect
			.poll(() => [board.dataset.ddIsland, list.dataset.ddIsland])
			.toEqual(["failed", "failed"]);
		expect(found(board, "[role=alert]").textContent).toBe(
			"This dashboard could not be loaded. Try again",
		);
		expect(told).toHaveLength(1);
		// What threw is the provider, no tile.
		expect(tiles).toEqual([undefined]);
		// Try again draws nothing while the client is still missing, and says so again.
		button(board, "Try again")?.click();
		await expect.poll(() => told.length).toBe(2);
		expect(board.dataset.ddIsland).toBe("failed");
		// The client arrives: every part is drawn, with nothing for the viewer to press.
		client.value = fakeClient(nothingAsked());
		await expect.poll(() => board.textContent).toContain("1,234");
		await expect.poll(() => list.querySelectorAll(".dd-list-open").length).toBe(2);
		expect(el.querySelector("[role=alert]")).toBeNull();
	});
});

describe("links the library draws", () => {
	/** A tile that draws one link with the provider's link component, as a list tile's row does. */
	const Linked = (href: string) =>
		function LinkedTile({ link: Link }: TileRendererProps) {
			if (Link === undefined) return null;
			return (
				<Link href={href} className="probe">
					Open it
				</Link>
			);
		};

	async function clicked(href: string, init: MouseEventInit = {}) {
		const went: string[] = [];
		const linked = { ...doc, widgets: { open: { kind: "linked", title: "Open", queries: {} } } };
		const { el } = page(() =>
			h(
				DashboardsProvider,
				{
					client: fakeClient(nothingAsked(), linked),
					renderers: { linked: Linked(href) },
					navigate: (to: string) => {
						went.push(to);
					},
				},
				() => h(Dashboard, { id: "default:overview" }),
			),
		);
		await expect.poll(() => el.querySelector("a.probe")).not.toBeNull();
		const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
		found(el, "a.probe").dispatchEvent(event);
		return { went, prevented: event.defaultPrevented };
	}

	it("go through the app's router on a plain click", async () => {
		expect(await clicked("/orders/7")).toEqual({ went: ["/orders/7"], prevented: true });
	});

	it.each([
		["a click with Cmd, which opens a tab", "/orders/7", { metaKey: true }],
		["a link to another origin", "https://example.com/orders/7", {}],
	])("leave %s to the browser", async (_what, href, init) => {
		expect(await clicked(href, init)).toEqual({ went: [], prevented: false });
	});
});
