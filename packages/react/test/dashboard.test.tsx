import type { TilesRequest } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dashboard, DashboardsError, DashboardsProvider, DashboardTile } from "../src/index";
import { fakeClient } from "./fake";

afterEach(cleanup);

function refreshFixture() {
	const base = fakeClient([]);
	const held = Promise.withResolvers<void>();
	const calls: TilesRequest[] = [];
	let amount = "1234";
	const getDashboard = vi.fn<typeof base.getDashboard>((id) => base.getDashboard(id));
	const client = {
		...base,
		getDashboard,
		async *tiles(request: TilesRequest) {
			const read = amount;
			calls.push(request);
			if (read === "2345") await held.promise;
			for await (const line of base.tiles(request)) {
				if ("done" in line || !line.ok || line.result.widgetId !== "open") {
					yield line;
					continue;
				}
				yield { ...line, result: { ...line.result, rows: [[{ t: "int" as const, v: read }]] } };
			}
		},
	};
	return {
		held,
		calls,
		getDashboard,
		client,
		setAmount: (next: string) => {
			amount = next;
		},
	};
}

describe("refreshing tile data", () => {
	it("refreshes each dashboard or standalone tile independently and ignores a late answer", async () => {
		const { held, calls, getDashboard, client, setAmount } = refreshFixture();
		const draw = (board: number, one: string) => (
			<DashboardsProvider client={client} locale="en-US">
				<section aria-label="Board">
					<Dashboard id="default:acme" refreshKey={board} />
				</section>
				<section aria-label="Standalone">
					<DashboardTile dashboardId="default:acme" widgetId="open" refreshKey={one} />
				</section>
			</DashboardsProvider>
		);
		const view = render(draw(0, "initial"));
		const board = within(screen.getByRole("region", { name: "Board" }));
		const one = within(screen.getByRole("region", { name: "Standalone" }));
		await board.findByText("1,234");
		await one.findByText("1,234");
		const documentReads = getDashboard.mock.calls.length;
		expect(calls).toHaveLength(2);
		view.rerender(draw(0, "initial"));
		expect(calls).toHaveLength(2);

		setAmount("2345");
		view.rerender(draw(1, "initial"));
		await expect.poll(() => calls.length).toBe(3);
		setAmount("5678");
		view.rerender(draw(2, "initial"));
		await board.findByText("5,678");
		held.resolve();

		view.rerender(draw(2, "changed"));
		await one.findByText("5,678");
		expect(board.getByText("5,678")).toBeTruthy();
		expect(board.queryByText("2,345")).toBeNull();
		expect(calls.slice(2).map((r) => r.tiles.length)).toEqual([3, 3, 1]);
		expect(getDashboard).toHaveBeenCalledTimes(documentReads);
	});
});

describe("<Dashboard filterBar>", () => {
	it("hands its filter bar the host's options, with no wrapper to write: the bar's keys turned off", async () => {
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<Dashboard id="default:acme" filterBar={{ shortcuts: false }} />
			</DashboardsProvider>,
		);
		const filter = await screen.findByRole("button", { name: /^Filter(,|$)/u });
		expect(filter.getAttribute("aria-keyshortcuts")).toBeNull();
		fireEvent.keyDown(document.body, { key: "f" });
		expect(screen.queryByRole("dialog", { name: "Filter" })).toBeNull();
	});
});

describe("<Dashboard>", () => {
	it("draws each tile's answer, a refusal on its own tile, and sends picks", async () => {
		const calls: TilesRequest[] = [];
		render(
			<DashboardsProvider client={fakeClient(calls)} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		expect(await screen.findByText("Acme overview")).toBeTruthy();
		expect(await screen.findByText("1,234")).toBeTruthy();
		expect(screen.getByText("Total")).toBeTruthy();
		expect(screen.getByRole("alert").textContent).toBe("Only admins can see revenue.");
		fireEvent.click(screen.getByRole("button", { name: "Filter by Status" }));
		fireEvent.click(await screen.findByRole("option", { name: "done" }));
		fireEvent.keyDown(document, { key: "Escape" });
		// Its tiles read every date, and its date control says so.
		fireEvent.click(screen.getByRole("button", { name: "Change Created: showing All time" }));
		fireEvent.click(await screen.findByRole("button", { name: "Last 7 days" }));
		await screen.findByRole("button", { name: "Reset" });
		await expect
			.poll(() => calls.at(-1)?.picks)
			.toEqual({
				status: { op: "equals", values: ["done"] },
				range: { last: 7, unit: "day", includeCurrent: true },
			});
	});
});

/** How the mounted dashboard says its tiles sit, and whether its filter bar is in its header. */
const frame = () => [
	document.querySelector<HTMLElement>(".dd-dashboard")?.dataset["tiles"],
	document.querySelector(".dd-header .dd-header-controls > .dd-fb-bar") !== null,
];

describe("how a dashboard is framed", () => {
	it.each([
		["one ruled sheet unless the host asks", {}, "sheet"],
		["cards with room between when the host asks", { tiles: "cards" as const }, "cards"],
	])("draws its tiles as %s, its filters in its header", async (_what, props, tiles) => {
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<Dashboard id="default:acme" {...props} />
			</DashboardsProvider>,
		);
		await screen.findByText("Acme overview");
		expect(frame()).toEqual([tiles, true]);
	});
});

/** A client whose first read of the dashboard is behind the server, which is at `current`. */
function behindOnce(calls: TilesRequest[], asked: (number | undefined)[], current: number) {
	const base = fakeClient(calls);
	let reads = 0;
	const stale = async function* (request: TilesRequest) {
		await Promise.resolve();
		for (const [i] of request.tiles.entries())
			yield { i, ok: false as const, error: { code: "VERSION_CONFLICT", message: "Behind." } };
		yield { done: true as const };
	};
	return {
		reads: () => reads,
		client: {
			...base,
			getDashboard: async (id: string) => {
				reads += 1;
				return { ...(await base.getDashboard(id)), version: Math.min(reads, current) };
			},
			tiles: (request: TilesRequest, signal?: AbortSignal) => {
				asked.push(request.version);
				return request.version === current ? base.tiles(request, signal) : stale(request);
			},
		},
	};
}

describe("a newer version on the server", () => {
	it("asks for tiles at the version shown, and on a conflict reads the dashboard again", async () => {
		const calls: TilesRequest[] = [];
		const asked: (number | undefined)[] = [];
		const { client, reads } = behindOnce(calls, asked, 2);
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		await expect.poll(() => reads()).toBeGreaterThan(1);
		await expect.poll(() => calls.at(-1)).toMatchObject({ version: 2 });
		expect(asked[0]).toBe(1);
	});
});

describe("messages", () => {
	it("show the host's words instead of the English defaults", async () => {
		const messages = {
			total: "Gesamt",
			rows: "Zeilen",
			reset: "Zurücksetzen",
			range: () => "Letzte 7 Tage",
		};
		render(
			<DashboardsProvider client={fakeClient([])} locale="de-DE" messages={messages}>
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		expect(await screen.findByText("Gesamt")).toBeTruthy();
		expect(screen.getAllByText("Zeilen").length).toBeGreaterThan(0);
		fireEvent.click(screen.getByRole("button", { name: /^Change Created: /u }));
		fireEvent.click(await screen.findByRole("button", { name: "Letzte 7 Tage" }));
		expect(await screen.findByRole("button", { name: "Zurücksetzen" })).toBeTruthy();
	});
});

/** A client whose control values fail until `reconnect`, then answer as usual. */
function offlineValues() {
	let offline = true;
	const base = fakeClient([]);
	const client = {
		...base,
		controlValues: (body: Parameters<typeof base.controlValues>[0]) =>
			offline ? Promise.reject(new Error("offline")) : base.controlValues(body),
	};
	return {
		client,
		reconnect: () => {
			offline = false;
		},
	};
}

describe("filters and rows", () => {
	it("lists a lookup control's values from the server", async () => {
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Filter by Priority" }));
		expect(await screen.findByRole("option", { name: "high" })).toBeTruthy();
		expect(screen.getByRole("listbox", { name: "Search priority…" })).toBeTruthy();
	});

	it("says when a lookup's values could not be read, with Retry", async () => {
		const client = { ...fakeClient([]), controlValues: () => Promise.reject(new Error("offline")) };
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Filter by Priority" }));
		expect(
			await screen.findByText("Could not load the values.", {}, { timeout: 3000 }),
		).toBeTruthy();
		expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
	});

	it("says to sign in where a lookup found the viewer signed out, with no Retry that could never pass", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const away = new DashboardsError(401, { code: "UNAUTHORIZED", message: "Sign in first." });
		const client = { ...fakeClient([]), controlValues: () => Promise.reject(away) };
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Filter by Priority" }));
		expect(
			await screen.findByText("Sign in again to load the values.", {}, { timeout: 3000 }),
		).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
		// Nothing was typed, so nothing is said not to match: the line above says why the list is empty.
		expect(screen.queryByText(/matches “”/u)).toBeNull();
	});

	it("says a lookup failed beside the values it still shows, and in the Filter menu", async () => {
		// Offline until Retry is pressed, then the values come back and the notice goes.
		const { client, reconnect } = offlineValues();
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard
					id="default:acme"
					view={{ picks: { priority: { op: "equals", values: ["high"] } } }}
				/>
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Change Priority: is high" }));
		expect(await screen.findByRole("option", { name: /high/u })).toBeTruthy();
		expect(
			await screen.findByText("Could not load the values.", {}, { timeout: 3000 }),
		).toBeTruthy();
		fireEvent.keyDown(document.body, { key: "Escape" });
		fireEvent.click(screen.getByRole("button", { name: "Filter" }));
		const menu = await screen.findByRole("dialog", { name: "Filter" });
		expect(
			await within(menu).findByText("Could not load the values.", {}, { timeout: 3000 }),
		).toBeTruthy();
		reconnect();
		fireEvent.click(within(menu).getByRole("button", { name: "Retry" }));
		await vi.waitFor(() => {
			expect(within(menu).queryByText("Could not load the values.")).toBeNull();
		});
	});

	it("opens the rows behind a tile in the drawer, a page at a time", async () => {
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const rows = await screen.findByRole("button", { name: "Rows behind Open tasks" });
		fireEvent.click(rows);
		const panel = await screen.findByRole("dialog", { name: "Open tasks" });
		expect(within(panel).queryByRole("complementary")).toBeNull();
		fireEvent.click(await within(panel).findByRole("tab", { name: "Tasks 3" }));
		expect(await within(panel).findByText("Fix login")).toBeTruthy();
		fireEvent.click(within(panel).getByRole("button", { name: "Show more" }));
		expect(await within(panel).findByText("Ship export")).toBeTruthy();
	});
});
