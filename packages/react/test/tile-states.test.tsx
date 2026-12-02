import type { Doc, TileResult, TilesRequest } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dashboard, type DashboardsClient, DashboardsProvider } from "../src/index";
import { doc, fakeClient } from "./fake";

// The states a dashboard shows before and instead of its answers, from one place: a dashboard
// whose document is not read yet says it is loading, in words a person sees and a screen reader
// hears; one whose document is known (on the server too, given it) is drawn as its layout, each
// tile loading; and a tile whose kind no renderer draws says so, naming the kind and the
// renderers there are, where it was drawn as a table.

afterEach(cleanup);

const read = { id: "default:acme", version: 0, document: doc, can: { edit: false, manage: false } };

/** A client whose dashboard never arrives: the first load, held. */
const waiting = (): DashboardsClient => ({
	...fakeClient([]),
	getDashboard: () => new Promise(() => {}),
});

function filteredSeed(tiles: Record<string, readonly TileResult[]>) {
	const calls: TilesRequest[] = [];
	const client: DashboardsClient = {
		...waiting(),
		tiles: async function* (request) {
			calls.push(request);
			await Promise.resolve();
			for (const [i] of request.tiles.entries())
				yield { i, ok: false, error: { code: "FORBIDDEN", message: "No access." } };
			yield { done: true };
		},
	};
	const draw = (filtered: boolean) => (
		<DashboardsProvider client={client} dashboards={{ "default:acme": read }} tiles={tiles}>
			<Dashboard
				id="default:acme"
				view={{ picks: filtered ? { status: { op: "equals", values: ["open"] } } : {} }}
			/>
		</DashboardsProvider>
	);
	return { calls, draw };
}

function changedSeed(
	id: string,
	tiles: Record<string, readonly TileResult[]>,
	change: "version" | "tab" | "viewer" | "client",
) {
	const first = doc.tabs[0];
	if (first === undefined) throw new Error("The fixture needs a first tab.");
	const document = { ...doc, tabs: [first, { ...first, id: "second" }] };
	const calls: TilesRequest[] = [];
	const clients = [waiting(), waiting()] as const;
	const answering = fakeClient(calls);
	const initial = {
		...clients[0],
		tiles: (request: TilesRequest) => answering.tiles(request),
	};
	const draw = (show: boolean) => (
		<DashboardsProvider
			client={show && change === "client" ? clients[1] : initial}
			viewerKey={show && change === "viewer" ? "two" : "one"}
			dashboards={{
				[id]: { ...read, document, version: show && change === "version" ? 1 : 0 },
			}}
			tiles={tiles}
		>
			{show ? (
				<Dashboard id={id} view={{ tab: change === "tab" ? "second" : first.id, picks: {} }} />
			) : null}
		</DashboardsProvider>
	);
	return { calls, draw };
}

describe("the first load", () => {
	it("says it is loading, visibly and to a screen reader, in the browser", () => {
		render(
			<DashboardsProvider client={waiting()} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const status = screen.getByRole("status");
		expect(status.textContent).toBe("Loading");
		expect(status.closest("[aria-busy='true']")).not.toBeNull();
	});

	it("says it is loading on the server, with no document given", () => {
		const html = renderToString(
			<DashboardsProvider client={waiting()} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		expect(html).toMatch(/role="status"[^>]*>Loading</u);
	});

	it("draws the layout on the server when the document is given, each tile loading", () => {
		const html = renderToString(
			<DashboardsProvider client={waiting()} locale="en-US" dashboards={{ "default:acme": read }}>
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		for (const title of ["Open tasks", "By status", "Revenue"]) expect(html).toContain(title);
		// Each holds its place, and says Loading to a screen reader: the theme draws the shapes.
		expect(
			html.match(/class="dd-tile-state"[^>]*aria-busy="true"[^>]*><span class="dd-sr">Loading</gu),
		).toHaveLength(3);
	});
});

describe("tile answers read on the server", () => {
	/** The answers the fake client gives, as a host's server read them for the page. */
	const answers = async () => {
		const results: TileResult[] = [];
		const widgets = ["open", "byStatus", "revenue"];
		const tiles = widgets.map((widgetId) => ({ widgetId }));
		for await (const line of fakeClient([]).tiles({ dashboardId: "default:acme", tiles })) {
			if ("done" in line) continue;
			const widgetId = widgets[line.i] ?? "";
			results.push(line.ok ? line.result : { widgetId, error: line.error });
		}
		return results;
	};

	it("discards the default seed on a filtered first render, even when the filter is cleared", async () => {
		const tiles = { "default:acme": await answers() };
		const { calls, draw } = filteredSeed(tiles);
		const html = renderToString(draw(true));
		expect(html).not.toContain("1,234");
		const host = document.createElement("div");
		host.innerHTML = html;
		const mounted = render(draw(true), { container: host, hydrate: true });
		expect(host.textContent).not.toContain("1,234");
		mounted.rerender(draw(false));
		expect(host.textContent).not.toContain("1,234");
		await expect.poll(() => calls.length).toBe(2);
	});

	it.each([
		{ change: "version", reads: 1 },
		{ change: "tab", reads: 1 },
		{ change: "viewer", reads: 0 },
		{ change: "client", reads: 0 },
	] as const)(
		"refuses the original seed when the $change changes before the board mounts",
		async ({ change, reads }) => {
			const id = read.id;
			const tiles = { [id]: await answers() };
			const { calls, draw } = changedSeed(id, tiles, change);
			const mounted = render(draw(false));
			mounted.rerender(draw(true));
			expect(mounted.container.textContent).not.toContain("1,234");
			await expect.poll(() => calls.length).toBe(reads);
		},
	);

	it("are drawn in the server's HTML, and the browser takes them over without asking again", async () => {
		const tiles = { "default:acme": await answers() };
		const page = (client: DashboardsClient) => (
			<DashboardsProvider
				client={client}
				locale="en-US"
				dashboards={{ "default:acme": read }}
				tiles={tiles}
			>
				<Dashboard id="default:acme" />
			</DashboardsProvider>
		);
		const html = renderToString(page(waiting()));
		expect(html).toContain("1,234");
		expect(html).not.toMatch(/class="dd-tile-state"[^>]*aria-busy="true"/u);
		const host = document.createElement("div");
		host.innerHTML = html;
		document.body.append(host);
		const calls: TilesRequest[] = [];
		const mismatched = vi.fn<(error: unknown) => void>();
		const errors = vi.spyOn(console, "error").mockReturnValue();
		render(page(fakeClient(calls)), {
			container: host,
			hydrate: true,
			onRecoverableError: mismatched,
		});
		await new Promise((resolve) => {
			setTimeout(resolve, 20);
		});
		expect(host.textContent).toContain("1,234");
		expect(calls).toEqual([]);
		expect([mismatched.mock.calls, errors.mock.calls]).toEqual([[], []]);
		errors.mockRestore();
		host.remove();
	});
});

describe("a tile of a kind no renderer draws", () => {
	const typo: Doc = {
		...doc,
		widgets: { ...doc.widgets, byStatus: { kind: "bra", title: "By status", queries: {} } },
	};
	const client = (): DashboardsClient => ({
		...fakeClient([]),
		getDashboard: (id) => Promise.resolve({ ...read, id, document: typo }),
	});

	it("says which kind it is and which renderers there are, and warns once in development", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		render(
			<DashboardsProvider client={client()} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const said = await screen.findByText(/No renderer draws "bra"/u);
		expect(said.textContent).toBe(
			'No renderer draws "bra". This dashboard draws: number, table, list.',
		);
		expect(said.closest(".dd-tile")?.querySelector("table")).toBeNull();
		expect(warn.mock.calls.filter(([m]) => String(m).includes('"bra"'))).toHaveLength(1);
		warn.mockRestore();
	});
});
